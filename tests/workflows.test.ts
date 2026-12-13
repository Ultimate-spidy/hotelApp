import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { randomUUID } from "node:crypto";
import { Context } from "@temporalio/activity";
import { ApplicationFailure } from "@temporalio/common";
import { Worker } from "@temporalio/worker";
import { TestWorkflowEnvironment } from "@temporalio/testing";
import type { HotelSearch, SupplierHotel } from "../src/shared";

const search: HotelSearch = {
  destination: "Portland",
  checkIn: "2026-07-12",
  checkOut: "2026-07-15",
  guests: 2
};

const offerA: SupplierHotel = {
  hotelId: "hotel-a",
  name: "A Hotel",
  price: 100
};
const offerB: SupplierHotel = {
  hotelId: "hotel-b",
  name: "B Hotel",
  price: 120
};

let environment: TestWorkflowEnvironment;

async function executeWorkflow(
  activities: {
    searchSupplierA: () => Promise<SupplierHotel[]>;
    searchSupplierB: () => Promise<SupplierHotel[]>;
  }
) {
  const taskQueue = `hotel-search-tests-${randomUUID()}`;
  const worker = await Worker.create({
    connection: environment.nativeConnection,
    namespace: environment.namespace,
    taskQueue,
    workflowsPath: require.resolve("../src/temporal/workflows.ts"),
    activities
  });

  return worker.runUntil(async () => {
    const handle = await environment.client.workflow.start(
      "searchHotelsWorkflow",
      {
        taskQueue,
        workflowId: `hotel-search-test-${randomUUID()}`,
        args: [search]
      }
    );
    return handle.result();
  });
}

beforeAll(async () => {
  environment = await TestWorkflowEnvironment.createTimeSkipping();
});

afterAll(async () => {
  await environment?.teardown();
});

describe("searchHotelsWorkflow", () => {
  it("returns supplier A when it has the cheaper rate", async () => {
    const result = await executeWorkflow({
      searchSupplierA: async () => [offerA],
      searchSupplierB: async () => [offerB]
    });

    expect(result.bestOffer.supplier).toBe("Supplier A");
    expect(result.bestOffer.price).toBe(100);
  });

  it("returns supplier B when it has the cheaper rate", async () => {
    const result = await executeWorkflow({
      searchSupplierA: async () => [offerB],
      searchSupplierB: async () => [offerA]
    });

    expect(result.bestOffer.supplier).toBe("Supplier B");
  });

  it("breaks equal-rate ties in favor of supplier A", async () => {
    const result = await executeWorkflow({
      searchSupplierA: async () => [{ ...offerA, price: 100 }],
      searchSupplierB: async () => [{ ...offerB, price: 100 }]
    });

    expect(result.bestOffer.supplier).toBe("Supplier A");
  });

  it("uses supplier B when supplier A fails", async () => {
    const result = await executeWorkflow({
      searchSupplierA: async () => {
        throw ApplicationFailure.nonRetryable("Supplier A unavailable");
      },
      searchSupplierB: async () => [offerB]
    });

    expect(result.bestOffer.supplier).toBe("Supplier B");
  });

  it("returns an error when both suppliers fail", async () => {
    const result = await executeWorkflow({
      searchSupplierA: async () => {
        throw ApplicationFailure.nonRetryable("Supplier A unavailable");
      },
      searchSupplierB: async () => {
        throw ApplicationFailure.nonRetryable("Supplier B unavailable");
      }
    });

    expect(result).toEqual({ error: "Both hotel suppliers failed to respond." });
  });

  it("uses the available result when one supplier returns no hotels", async () => {
    const result = await executeWorkflow({
      searchSupplierA: async () => [],
      searchSupplierB: async () => [offerB]
    });

    expect(result.bestOffer.name).toBe("B Hotel");
  });

  it('returns "No hotels found" when both suppliers return empty lists', async () => {
    const result = await executeWorkflow({
      searchSupplierA: async () => [],
      searchSupplierB: async () => []
    });

    expect(result).toEqual({ error: "No hotels found." });
  });

  it("retries a supplier that fails twice before succeeding", async () => {
    let attempts = 0;
    const result = await executeWorkflow({
      searchSupplierA: async () => {
        attempts += 1;
        if (attempts < 3) {
          throw new Error("Temporary supplier failure");
        }
        return [offerA];
      },
      searchSupplierB: async () => {
        throw ApplicationFailure.nonRetryable("Supplier B unavailable");
      }
    });

    expect(attempts).toBe(3);
    expect(result.bestOffer.name).toBe("A Hotel");
  });

  it("cancels a supplier that exceeds the five-second deadline", async () => {
    let slowSupplierCancelled = false;
    const result = await executeWorkflow({
      searchSupplierA: async () => [offerA],
      searchSupplierB: async () =>
        new Promise<SupplierHotel[]>((_resolve, reject) => {
          const timer = setTimeout(() => reject(new Error("Supplier did not cancel")), 10_000);
          const { cancellationSignal } = Context.current();
          cancellationSignal.addEventListener("abort", () => {
            slowSupplierCancelled = true;
            clearTimeout(timer);
            reject(new Error("Supplier activity cancelled"));
          });
        })
    });

    expect(result.bestOffer.supplier).toBe("Supplier A");
    expect(slowSupplierCancelled).toBe(true);
  });

  it("stops supplier activities when the workflow is cancelled", async () => {
    const taskQueue = `hotel-search-cancel-${randomUUID()}`;
    let markActivityStarted!: () => void;
    let markActivityCancelled!: () => void;
    const activityStarted = new Promise<void>((resolve) => {
      markActivityStarted = resolve;
    });
    const activityCancelled = new Promise<void>((resolve) => {
      markActivityCancelled = resolve;
    });
    const worker = await Worker.create({
      connection: environment.nativeConnection,
      namespace: environment.namespace,
      taskQueue,
      workflowsPath: require.resolve("../src/temporal/workflows.ts"),
      activities: {
        searchSupplierA: () => {
          markActivityStarted();
          return new Promise<SupplierHotel[]>((_resolve, reject) => {
            const { cancellationSignal } = Context.current();
            cancellationSignal.addEventListener(
              "abort",
              () => {
                markActivityCancelled();
                reject(new Error("Supplier activity cancelled"));
              },
              { once: true }
            );
          });
        },
        searchSupplierB: async () => [offerB]
      }
    });

    await worker.runUntil(async () => {
      const handle = await environment.client.workflow.start(
        "searchHotelsWorkflow",
        {
          taskQueue,
          workflowId: `hotel-search-cancel-test-${randomUUID()}`,
          args: [search]
        }
      );
      await activityStarted;
      await handle.cancel();
      await expect(handle.result()).rejects.toThrow();
      await activityCancelled;
    });
  });
});
