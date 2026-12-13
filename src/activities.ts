import { Context } from "@temporalio/activity";
import type { HotelSearch, SupplierHotel } from "./shared";

const supplierBaseUrl = process.env.SUPPLIER_API_URL ?? "http://localhost:3001";

async function fetchSupplier(
  supplierPath: "/supplierA/hotels" | "/supplierB/hotels",
  search: HotelSearch
): Promise<SupplierHotel[]> {
  const url = new URL(supplierPath, supplierBaseUrl);
  url.search = new URLSearchParams({
    destination: search.destination,
    checkIn: search.checkIn,
    checkOut: search.checkOut,
    guests: String(search.guests)
  }).toString();

  const controller = new AbortController();
  const cancellationSignal = Context.current().cancellationSignal;
  cancellationSignal.addEventListener("abort", () => controller.abort(), { once: true });

  const response = await fetch(url, { signal: controller.signal });
  if (!response.ok) {
    throw new Error(`Supplier returned HTTP ${response.status}`);
  }

  const body: unknown = await response.json();
  if (
    !Array.isArray(body) ||
    !body.every(
      (hotel) =>
        hotel !== null &&
        typeof hotel === "object" &&
        typeof hotel.hotelId === "string" &&
        typeof hotel.name === "string" &&
        typeof hotel.price === "number"
    )
  ) {
    throw new Error("Supplier returned an invalid hotel list");
  }

  return body as SupplierHotel[];
}

export function searchSupplierA(search: HotelSearch) {
  return fetchSupplier("/supplierA/hotels", search);
}

export function searchSupplierB(search: HotelSearch) {
  return fetchSupplier("/supplierB/hotels", search);
}
