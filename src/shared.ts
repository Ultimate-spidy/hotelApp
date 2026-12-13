export interface HotelSearch {
  destination: string;
  checkIn: string;
  checkOut: string;
  guests: number;
}

export interface HotelOffer {
  hotelId: string;
  name: string;
  price: number;
  supplier: "Supplier A" | "Supplier B";
}

export interface SupplierHotel {
  hotelId: string;
  name: string;
  price: number;
}

export interface SearchResponse {
  bestOffer: HotelOffer;
}

export type HotelSearchResult =
  | SearchResponse
  | { error: "Both hotel suppliers failed to respond." | "No hotels found." };
