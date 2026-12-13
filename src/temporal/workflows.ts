import {
  CancellationScope,
  isCancellation,
  proxyActivities,
  sleep
} from "@temporalio/workflow";
import type { HotelSearch, HotelSearchResult, SupplierHotel } from "../shared";

interface SupplierActivities {
  searchSupplierA(search: HotelSearch): Promise<SupplierHotel[]>;
  searchSupplierB(search: HotelSearch): Promise<SupplierHotel[]>;
}

const { searchSupplierA, searchSupplierB } = proxyActivities<SupplierActivities>({
  startToCloseTimeout: "15 seconds",
  retry: {
    initialInterval: "200 milliseconds",
    backoffCoefficient: 2,
    maximumInterval: "1 second",
    maximumAttempts: 3
  }
});

type SupplierResult =
  | { status: "success"; hotels: SupplierHotel[] }
  | { status: "failed"; error: string }
  | { status: "timeout" }
  | { status: "cancelled"; error: unknown };

async function fetchWithDeadline(
  activity: () => Promise<SupplierHotel[]>,
  deadlineMs: number
): Promise<SupplierResult> {
  const activityScope = new CancellationScope();
  const timerScope = new CancellationScope();

  const activityResult = activityScope.run(activity).then(
    (hotels): SupplierResult => ({ status: "success", hotels }),
    (error: unknown): SupplierResult => {
      return {
        status: "failed",
        error: error instanceof Error ? error.message : "Supplier request failed"
      } satisfies SupplierResult;
    }
  );

  const timerResult = timerScope
    .run(async (): Promise<SupplierResult> => {
      await sleep(deadlineMs);
      return { status: "timeout" };
    })
    .catch((error: unknown) => {
      if (isCancellation(error)) {
        return undefined;
      }
      throw error;
    });

  const workflowCancellation: Promise<SupplierResult> = CancellationScope.current().cancelRequested.then(
    () => {
      throw new Error("Workflow cancellation signal resolved unexpectedly");
    },
    (error: unknown) => {
      if (isCancellation(error)) {
        return { status: "cancelled", error };
      }
      throw error;
    }
  );

  const result = await Promise.race([
    activityResult,
    timerResult,
    workflowCancellation
  ]);
  if (!result) {
    throw new Error("Supplier deadline timer was cancelled unexpectedly");
  }
  if (result.status === "cancelled") {
    activityScope.cancel();
    timerScope.cancel();
    throw result.error;
  }

  if (result.status === "timeout") {
    activityScope.cancel();
  } else {
    timerScope.cancel();
  }

  return result;
}

export async function searchHotelsWorkflow(search: HotelSearch): Promise<HotelSearchResult> {
  const [supplierA, supplierB] = await Promise.all([
    fetchWithDeadline(() => searchSupplierA(search), 5_000),
    fetchWithDeadline(() => searchSupplierB(search), 5_000)
  ]);

  const successfulSuppliers = [supplierA, supplierB].filter(
    (result) => result.status === "success"
  );

  if (successfulSuppliers.length === 0) {
    return { error: "Both hotel suppliers failed to respond." };
  }

  const offers = [
    ...(supplierA.status === "success"
      ? supplierA.hotels.map((hotel) => ({ ...hotel, supplier: "Supplier A" as const }))
      : []),
    ...(supplierB.status === "success"
      ? supplierB.hotels.map((hotel) => ({ ...hotel, supplier: "Supplier B" as const }))
      : [])
  ];

  if (offers.length === 0) {
    return { error: "No hotels found." };
  }

  offers.sort((left, right) => {
    const priceDifference = left.price - right.price;
    if (priceDifference !== 0) {
      return priceDifference;
    }
    if (left.supplier !== right.supplier) {
      return left.supplier === "Supplier A" ? -1 : 1;
    }
    return left.hotelId.localeCompare(right.hotelId);
  });

  return { bestOffer: offers[0] };
}
