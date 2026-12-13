# Stayfinder — Hotel Rate Comparator

A full-stack TypeScript demo that compares mock hotel offers from two suppliers. An Express API starts a Temporal workflow, which calls both supplier activities in parallel, retries transient failures, and chooses the lowest rate (breaking ties in favor of Supplier A). The React frontend displays the best offer and handles loading and error states.

## Requirements

- Node.js 20+
- Docker Desktop

## Run locally

1. Start a local Temporal server:

   ```sh
   docker run --rm --name hotel-temporal -p 7233:7233 -p 8233:8233 temporalio/temporal:latest server start-dev --ip 0.0.0.0 --ui-port 8233
   ```

2. Install dependencies and start the API, worker, and frontend:

   ```sh
   npm install
   npm run dev
   ```

3. Open [http://localhost:5173](http://localhost:5173). The Temporal Web UI is available at [http://localhost:8233](http://localhost:8233).

The API listens on port 3001. Its mock supplier endpoints are `GET /supplierA/hotels` and `GET /supplierB/hotels`; the search endpoint is `POST /api/search-hotels`.

## Test and build

```sh
npm test
npm run build
```

Workflow tests cover rate comparison, deterministic ties, supplier failures, empty results, retry behavior, and cancelling a slow supplier.

## Mock supplier behavior

Copy `.env.example` to `.env` to configure the local API and supplier simulations. `SUPPLIER_A_DELAY_MS` / `SUPPLIER_B_DELAY_MS` add response delays. `SUPPLIER_A_FAIL_ATTEMPTS` / `SUPPLIER_B_FAIL_ATTEMPTS` make the corresponding supplier return temporary errors for the configured number of requests. Each workflow gives each supplier five seconds before cancelling its activity and continuing with any available offers.

## GitHub

The repository is public, so `kaushal@tripare.com` can read it without a separate collaborator invitation.
