import "dotenv/config";
import express from "express";
import { Client, Connection } from "@temporalio/client";
import { randomUUID } from "node:crypto";
import type { HotelSearch, SupplierHotel } from "./shared";
import { searchHotelsWorkflow } from "./temporal/workflows";

const app = express();
const port = Number(process.env.API_PORT ?? 3001);
app.use(express.json());

const supplierFailures = {
  supplierA: 0,
  supplierB: 0
};

const hotelsBySupplier: Record<"supplierA" | "supplierB", SupplierHotel[]> = {
  supplierA: [
    { hotelId: "grand-plaza", name: "The Grand Plaza", price: 189 },
    { hotelId: "riverside-suites", name: "Riverside Suites", price: 149 },
    { hotelId: "garden-house", name: "Garden House Hotel", price: 172 }
  ],
  supplierB: [
    { hotelId: "grand-plaza", name: "The Grand Plaza", price: 175 },
    { hotelId: "riverside-suites", name: "Riverside Suites", price: 155 },
    { hotelId: "garden-house", name: "Garden House Hotel", price: 172 }
  ]
};

function delay(milliseconds: number) {
  return new Promise((resolve) => setTimeout(resolve, milliseconds));
}

function supplierEndpoint(supplier: "supplierA" | "supplierB") {
  return async (_req: express.Request, res: express.Response) => {
    const key = supplier === "supplierA" ? "SUPPLIER_A" : "SUPPLIER_B";
    const configuredDelay = Number(process.env[`${key}_DELAY_MS`] ?? 0);
    const failureLimit = Number(process.env[`${key}_FAIL_ATTEMPTS`] ?? 0);

    if (configuredDelay > 0) {
      await delay(configuredDelay);
    }

    if (supplierFailures[supplier] < failureLimit) {
      supplierFailures[supplier] += 1;
      res.status(503).json({ error: `${supplier} is temporarily unavailable` });
      return;
    }

    res.json(hotelsBySupplier[supplier]);
  };
}

app.get("/health", (_req, res) => {
  res.status(temporalClient ? 200 : 503).json({
    status: temporalClient ? "ok" : "degraded",
    temporal: temporalClient ? "connected" : "disconnected"
  });
});

app.get("/supplierA/hotels", supplierEndpoint("supplierA"));
app.get("/supplierB/hotels", supplierEndpoint("supplierB"));

let temporalClient: Client | undefined;

app.post("/api/search-hotels", async (req, res) => {
  const { destination, checkIn, checkOut, guests } = req.body ?? {};
  if (
    typeof destination !== "string" ||
    !destination.trim() ||
    typeof checkIn !== "string" ||
    typeof checkOut !== "string" ||
    !/^\d{4}-\d{2}-\d{2}$/.test(checkIn) ||
    !/^\d{4}-\d{2}-\d{2}$/.test(checkOut) ||
    Date.parse(checkOut) <= Date.parse(checkIn) ||
    !Number.isInteger(guests) ||
    guests < 1 ||
    guests > 12
  ) {
    res.status(400).json({
      error: "Enter a destination, valid dates, and between 1 and 12 guests."
    });
    return;
  }

  const search: HotelSearch = {
    destination: destination.trim(),
    checkIn,
    checkOut,
    guests
  };

  try {
    if (!temporalClient) {
      throw new Error("Temporal client is not connected");
    }
    const workflowId = `hotel-search-${randomUUID()}`;
    const handle = await temporalClient.workflow.start(searchHotelsWorkflow, {
      taskQueue: "hotel-search",
      workflowId,
      args: [search]
    });

    res.on("close", () => {
      if (!res.writableEnded) {
        void handle.cancel();
      }
    });

    const result = await handle.result();
    if (!res.headersSent && "error" in result) {
      res.status(result.error === "No hotels found." ? 404 : 502).json(result);
    } else if (!res.headersSent) {
      res.json(result);
    }
  } catch (error) {
    if (res.headersSent || res.destroyed) {
      return;
    }
    const message = error instanceof Error ? error.message : "Hotel search failed.";
    const status = message.includes("Temporal client is not connected") ? 503 : 502;
    res.status(status).json({ error: message });
  }
});

async function start() {
  app.listen(port, () => {
    console.log(`Hotel search API listening on http://localhost:${port}`);
  });

  try {
    const connection = await Connection.connect({
      address: process.env.TEMPORAL_ADDRESS ?? "localhost:7233"
    });
    temporalClient = new Client({
      connection,
      namespace: process.env.TEMPORAL_NAMESPACE ?? "default"
    });
    console.log("Connected to Temporal.");
  } catch (error) {
    console.error(
      "Could not connect to Temporal. Search requests will return 503 until the API is restarted after Temporal is available.",
      error
    );
  }
}

start().catch((error: unknown) => {
  console.error("Could not start the API server.", error);
  process.exitCode = 1;
});
