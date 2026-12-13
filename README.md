# StayCompare – Hotel Rate Comparator

StayCompare is a full-stack TypeScript application that compares hotel rates from two mock suppliers and returns the cheapest available option. Users enter a city and travel dates, and a Temporal workflow handles supplier requests, retries, timeouts, and cancellation.

The application also includes configurable demo scenarios to test how the system behaves when suppliers are slow, unavailable, or return no hotels.

## Features

- Hotel search by city, check-in date, and check-out date.
- Parallel requests to two hotel suppliers.
- Automatic selection of the lowest available nightly rate.
- Deterministic tie-breaking in favour of Supplier A.
- Automatic retries for failed supplier requests.
- Independent five-second deadlines for each supplier.
- Partial results when only one supplier responds successfully.
- Search cancellation from the frontend.
- Loading states, error messages, and supplier status indicators.
- Automated unit, API, and Temporal workflow tests.

## Tech Stack

| Component | Technology |
| --- | --- |
| Frontend | React 18, TypeScript, Vite, CSS |
| Backend | Node.js 22, Express.js, TypeScript |
| Workflow orchestration | Temporal TypeScript SDK 1.13.2 |
| Testing | Node.js Test Runner, tsx, @temporalio/testing |
| Continuous integration | GitHub Actions |

## Getting Started

### Prerequisites

Install the following before running the project:

- [Node.js 22](https://nodejs.org/) (includes npm)
- [Temporal CLI](https://docs.temporal.io/cli#install)

Verify the installation:

```bash
node --version
npm --version
temporal --version
```

No separate database, API credentials, or paid services are required.

### 1. Install dependencies

Open a terminal in the project root (the folder containing `package.json`).

```bash
npm ci
```

The project includes `package-lock.json` for reproducible dependency installation. If the lockfile is missing, use `npm install` instead.

### 2. Start Temporal

In the first terminal, run:

```bash
temporal server start-dev
```

Keep this terminal running. It starts the local Temporal service and its web dashboard.

### 3. Start the application

Open a second terminal in the project root:

```bash
npm run dev
```

This starts the React frontend, Express backend, and Temporal worker together.

Alternatively, start each process in a separate terminal:

```bash
npm run dev:backend
npm run dev:worker
npm run dev:frontend
```

### 4. Open the application

| Service | Address |
| --- | --- |
| React frontend | [http://localhost:5173](http://localhost:5173) |
| Express backend | [http://localhost:4000](http://localhost:4000) |
| Temporal dashboard | [http://localhost:8233](http://localhost:8233) |
| Temporal service | `127.0.0.1:7233` |

Enter a city and travel dates, then click **Search hotels**. The results show the cheapest hotel, its supplier, the nightly price, and the status of both suppliers.

The **Developer demo scenarios** section allows different supplier behaviours to be tested. To try cancellation, select **Long requests (try Cancel)**, start a search, and click **Cancel search** within five seconds.

Use the Temporal dashboard to inspect workflow executions, activity attempts, and execution history. Press `Ctrl+C` in the terminals to stop the processes.

## How It Works

```mermaid
flowchart TD
    UI["React frontend"] -->|"Search request"| API["Express API / Temporal Client"]
    UI -->|"Cancel request or disconnect"| API
    API -->|"Start or cancel workflow"| T["Temporal Service"]
    T <-->|"Task queue"| W["Temporal Worker"]
    W --> WF["Hotel search workflow"]
    WF -->|"Activity A"| A["Supplier A API"]
    WF -->|"Activity B"| B["Supplier B API"]
    A --> C["Compare available rates"]
    B --> C
    C -->|"Workflow result"| T
    T --> API
    API -->|"Search response"| UI
```

1. The frontend sends the city, dates, and selected scenario to the Express API.
2. The API validates the request, assigns a request ID, and starts the `searchHotels` workflow on the `hotel-rate-search` task queue.
3. The workflow starts both supplier activities concurrently using `Promise.all`. The activities make HTTP requests to the mock supplier endpoints.
4. Temporal manages retries and cancellation independently for each supplier.
5. The workflow compares all available hotel offers and selects the lowest price. If prices are equal, Supplier A is preferred, followed by hotel ID for consistent ordering.
6. The API returns the result to the frontend, along with both supplier statuses.

Network requests are performed in activities rather than in the workflow itself, keeping the workflow deterministic.

### Retry and timeout handling

| Setting | Value |
| --- | --- |
| Maximum activity attempts | 3 |
| Initial retry interval | 200 ms |
| Retry backoff factor | 2 |
| Maximum retry interval | 1 second |
| Deadline per supplier | 5 seconds, including retries |
| Workflow execution limit | 30 seconds |

Each supplier has its own Temporal cancellation scope. If a supplier exceeds its deadline, the workflow requests cancellation of that activity and continues with the other supplier's result if available.

Activities use heartbeats to receive cancellation signals and abort their HTTP requests. The mock endpoints also clear pending timers when connections close. The workflow waits for cancellation acknowledgement, so the final response may take slightly longer than five seconds (or until an activity timeout if the worker is unreachable).

### Handling errors and cancellation

A failed or timed-out supplier does not prevent the workflow from using a successful response from the other supplier. Empty hotel lists are treated as valid responses. If both suppliers are unavailable, the workflow returns an error through a non-retryable application failure.

When the user clicks **Cancel search**, the frontend sends a cancellation request to the backend and aborts the original HTTP request. The API also requests workflow cancellation when the client disconnects. Root workflow cancellation is propagated after the supplier activities settle.

## API Reference

### POST `/api/search-hotels`

Starts a hotel search and returns the best available rate.

Example request:

```json
{
  "city": "New Delhi",
  "checkIn": "2027-01-01",
  "checkOut": "2027-01-03",
  "scenario": "a-cheaper"
}
```

- `city`: Required, non-empty string (maximum 80 characters).
- `checkIn` and `checkOut`: Required dates in `YYYY-MM-DD` format. Check-out must be later than check-in.
- `scenario`: Optional demo scenario; defaults to `a-cheaper`.
- `requestId`: Optional client-generated UUID, used when cancelling a search explicitly.

Example successful response (HTTP 200):

```json
{
  "best": {
    "hotelId": "central",
    "name": "New Delhi Central Suites",
    "price": 3200,
    "supplier": "A"
  },
  "suppliers": [
    {
      "supplier": "A",
      "status": "available",
      "count": 3
    },
    {
      "supplier": "B",
      "status": "available",
      "count": 3
    }
  ],
  "currency": "INR",
  "requestId": "a generated UUID",
  "message": "Best rate found"
}
```

Supplier statuses are `available`, `empty`, `unavailable`, and `timeout`.

If no hotels are found, the API returns HTTP 200 with `best: null` and a message explaining the result. Error responses use the format `{ "error": "..." }`.

| HTTP status | Meaning |
| --- | --- |
| 200 | Search completed, including searches with no available hotels |
| 400 | Invalid input or malformed JSON |
| 409 | Search cancelled or duplicate active request ID |
| 502 | Both suppliers unavailable |
| 503 | Temporal or service failure |

### DELETE `/api/search-hotels/:requestId`

Requests cancellation of an active search.

To use this endpoint, include a client-generated UUID as `requestId` in the original POST request and send a DELETE request with the same UUID while the search is running.

| HTTP status | Meaning |
| --- | --- |
| 202 | Cancellation request accepted |
| 404 | No active search with that request ID |
| 503 | Cancellation could not be requested |

HTTP 202 acknowledges the cancellation request; it does not guarantee that every activity has already stopped.

### GET `/supplierA/hotels` and `/supplierB/hotels`

Mock hotel supplier endpoints.

Example query string:

```text
city=Delhi&checkIn=2027-01-01&checkOut=2027-01-03&scenario=a-cheaper
```

Both endpoints return a list of hotels containing `hotelId`, `name`, and `price`. Simulated supplier failures return HTTP 503.

For the retry scenario, Supplier A uses the `x-attempt` header (set by the Temporal activity) to fail the first two attempts and return hotel data on the third attempt.

### GET `/health`

Returns `{ "status": "ok" }` when the HTTP server is running. This is a liveness check, not a full Temporal readiness check.

## Demo Scenarios

The following scenarios can be selected from the frontend or passed in the API request.

| Scenario | Expected behaviour |
| --- | --- |
| `a-cheaper` | Supplier A selected at ₹3,200 |
| `b-cheaper` | Supplier B selected at ₹2,800 |
| `tie` | Supplier A selected at ₹3,000 |
| `a-fails` | Supplier B selected at ₹3,900 |
| `both-fail` | Search fails with HTTP 502 |
| `a-empty` | Supplier B selected at ₹3,900 |
| `both-empty` | No hotels found |
| `a-slow` | Supplier A times out; Supplier B is used |
| `a-retry` | Supplier A succeeds on attempt 3 at ₹3,200 |
| `cancel` | Active workflow is cancelled when the user cancels |

In the `cancel` scenario, both suppliers time out if the user does not cancel the search.

## Testing and Build

Run these commands from the project root:

```bash
npm run test:unit
npm run test:workflow
npm run typecheck
npm run build
```

The project also provides `npm test` as a test command.

- **Unit and API tests:** Cover price comparison, input validation, mock supplier behaviour, HTTP endpoints, and API cancellation using an injected gateway.
- **Workflow tests:** Run a real Temporal worker with HTTP mock suppliers and cover all ten demo scenarios, including retries, timeouts, parallel requests, cancellation, and a full API-to-Temporal integration test. The tests verify activity attempts and closure of cancelled supplier connections.
- **Type checking:** Checks the frontend and backend TypeScript code.
- **Production build:** Compiles the backend and builds the React frontend with Vite.

The workflow tests start their own Temporal test server using `TestWorkflowEnvironment.createLocal()`. They do not require the development server to be running, but internet access may be needed to download the test server binary on the first run.

### Verification Results

The application was verified in a local Windows development environment on December 12, 2026.

| Check | Result |
| --- | --- |
| Unit and API tests | 17 passed, 0 failed |
| Temporal workflow test run | 12 passed, 0 failed |
| TypeScript type checking | Passed |
| Production build | Passed |
| Browser hotel search | Passed |

See [VERIFICATION.md](VERIFICATION.md) for additional verification details.

Temporal dependencies are pinned to the same SDK version, and `package-lock.json` is included to ensure reproducible dependency installation.

The GitHub Actions CI configuration runs type checking, the production build, and automated tests.

### Running the built application

After running `npm run build`, keep Temporal running and execute the following commands in three separate terminals:

```bash
npm run start:backend
npm run start:worker
npm run preview
```

The frontend preview is available at [http://localhost:4173](http://localhost:4173).

## Configuration

Default settings work for local development. The following environment variables can be set in the terminal when custom configuration is needed:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4000` | Backend and supplier API port |
| `TEMPORAL_ADDRESS` | `127.0.0.1:7233` | Temporal service address |
| `TEMPORAL_NAMESPACE` | `default` | Temporal namespace |
| `SUPPLIER_BASE_URL` | `http://127.0.0.1:4000` (or configured `PORT`) | Supplier API base URL used by the worker |
| `API_URL` | `http://127.0.0.1:4000` | Vite development and preview API proxy |

Environment variables are read from the shell. A separate `.env` loader is not required.

## Project Structure

```text
.
├── backend/             # Express API, suppliers, activities, workflow and worker
├── frontend/            # React components, styles and Vite configuration
├── shared/              # Shared types, scenarios and validation
├── tests/               # Unit, API and Temporal workflow tests
├── .github/             # CI workflow
├── .gitignore
├── package.json         # Dependencies and run/build/test scripts
├── package-lock.json    # Locked dependency versions
├── tsconfig.json
├── tsconfig.build.json
├── README.md
└── VERIFICATION.md
```

## Assumptions and Limitations

- Hotel listings and nightly INR rates are simulated. The project does not connect to live hotel suppliers or support actual reservations.
- The city changes the mock hotel names. Travel dates are validated and passed to the suppliers but do not change the mock prices.
- The comparison selects the lowest individual nightly offer across both supplier lists. It does not match room types, calculate total stay costs, or include taxes, occupancy, or currency conversion.
- If one supplier returns an empty list and the other fails, no rate is available and the result includes a partial-result warning.
- Active request IDs are stored in backend memory. The application is designed for a single-instance local setup and does not include authentication or shared storage.
- A public deployment would require access controls, rate limiting, shared cancellation routing, and real supplier credentials. Request UUIDs are for correlation, not authentication.
- The frontend uses `crypto.randomUUID()`, which requires localhost or HTTPS. The Vite proxy handles local API requests. Test timing tolerances account for normal scheduling delays.

## References

- [Temporal TypeScript SDK](https://docs.temporal.io/develop/typescript)
- [Temporal CancellationScope API](https://typescript.temporal.io/api/classes/workflow.CancellationScope)
- [Temporal Activity Context and heartbeats](https://typescript.temporal.io/api/classes/activity.Context)
- [Temporal Testing Guide](https://docs.temporal.io/develop/typescript/best-practices/testing-suite)
