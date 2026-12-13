import "dotenv/config";
import { NativeConnection, Worker } from "@temporalio/worker";
import * as activities from "./activities";

async function start() {
  const connection = await NativeConnection.connect({
    address: process.env.TEMPORAL_ADDRESS ?? "localhost:7233"
  });
  const worker = await Worker.create({
    connection,
    namespace: process.env.TEMPORAL_NAMESPACE ?? "default",
    taskQueue: "hotel-search",
    workflowsPath: require.resolve("./temporal/workflows.ts"),
    activities
  });

  console.log("Temporal worker listening on task queue: hotel-search");
  await worker.run();
}

start().catch((error: unknown) => {
  console.error("Could not start the Temporal worker. Is Temporal running?", error);
  process.exitCode = 1;
});
