import { useRef, useState } from "react";
import type { FormEvent } from "react";
import type { SearchResponse } from "./shared";

const today = new Date();
const todayString = new Date(today.getTime() - today.getTimezoneOffset() * 60_000)
  .toISOString()
  .slice(0, 10);
const tomorrow = new Date(today);
tomorrow.setDate(tomorrow.getDate() + 1);
const tomorrowString = new Date(
  tomorrow.getTime() - tomorrow.getTimezoneOffset() * 60_000
)
  .toISOString()
  .slice(0, 10);

export default function App() {
  const [destination, setDestination] = useState("");
  const [checkIn, setCheckIn] = useState(todayString);
  const [checkOut, setCheckOut] = useState(tomorrowString);
  const [guests, setGuests] = useState(2);
  const [result, setResult] = useState<SearchResponse | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);
  const activeSearch = useRef<AbortController | null>(null);

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    setResult(null);
    const controller = new AbortController();
    activeSearch.current = controller;

    try {
      const response = await fetch("/api/search-hotels", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ destination, checkIn, checkOut, guests }),
        signal: controller.signal
      });

      let body: unknown;
      try {
        const responseText = await response.text();
        body = responseText ? JSON.parse(responseText) : null;
      } catch {
        throw new Error(
          response.ok
            ? "The search service returned an invalid response."
            : "The hotel search service is unavailable. Check that the API and Temporal server are running."
        );
      }

      if (!response.ok) {
        const message =
          body !== null &&
          typeof body === "object" &&
          "error" in body &&
          typeof body.error === "string"
            ? body.error
            : `Hotel search failed (HTTP ${response.status}).`;
        throw new Error(message);
      }
      if (
        body === null ||
        typeof body !== "object" ||
        !("bestOffer" in body)
      ) {
        throw new Error("The search service returned an invalid response.");
      }
      setResult(body as SearchResponse);
    } catch (searchError) {
      setError(controller.signal.aborted
        ? "Search cancelled."
        : searchError instanceof Error
          ? searchError.message
          : "We couldn't reach the hotel search service.");
    } finally {
      activeSearch.current = null;
      setLoading(false);
    }
  }

  return (
    <main className="page-shell">
      <header className="topbar">
        <a className="brand" href="/" aria-label="Stayfinder home">
          <span className="brand-mark" aria-hidden="true">S</span>
          <span>stayfinder</span>
        </a>
        <span className="topbar-note">Find your next stay</span>
      </header>

      <section className="hero">
        <div className="hero-copy">
          <p className="eyebrow">A better stay starts here</p>
          <h1>One search.<br />Better hotel rates.</h1>
          <p className="hero-description">
            Compare live offers from trusted hotel partners and find the right
            stay for your trip.
          </p>
        </div>
        <div className="hero-art" aria-hidden="true">
          <span className="sun" />
          <span className="hill hill-back" />
          <span className="hill hill-front" />
          <span className="hotel-shape">
            <span className="hotel-roof" />
            <span className="hotel-body">
              <i /><i /><i /><i /><i /><i />
            </span>
          </span>
        </div>
      </section>

      <section className="search-card" aria-labelledby="search-title">
        <div className="card-heading">
          <div>
            <p className="eyebrow">Plan your trip</p>
            <h2 id="search-title">Where would you like to go?</h2>
          </div>
          <span className="partner-note"><span /> Comparing 2 partners</span>
        </div>

        <form className="search-form" onSubmit={handleSubmit}>
          <label className="field destination-field">
            <span>Destination</span>
            <input
              required
              value={destination}
              onChange={(event) => setDestination(event.target.value)}
              placeholder="City or hotel name"
              autoComplete="address-level2"
            />
          </label>
          <label className="field">
            <span>Check in</span>
            <input
              required
              type="date"
              min={todayString}
              value={checkIn}
              onChange={(event) => setCheckIn(event.target.value)}
            />
          </label>
          <label className="field">
            <span>Check out</span>
            <input
              required
              type="date"
              min={checkIn}
              value={checkOut}
              onChange={(event) => setCheckOut(event.target.value)}
            />
          </label>
          <label className="field guests-field">
            <span>Guests</span>
            <select
              value={guests}
              onChange={(event) => setGuests(Number(event.target.value))}
            >
              {[1, 2, 3, 4, 5, 6].map((count) => (
                <option key={count} value={count}>
                  {count} {count === 1 ? "guest" : "guests"}
                </option>
              ))}
            </select>
          </label>
          <div className="submit-actions">
            <button className="search-button" type="submit" disabled={loading}>
            {loading ? (
              <>
                <span className="spinner" aria-hidden="true" />
                Searching
              </>
            ) : (
              <>
                <svg viewBox="0 0 24 24" aria-hidden="true">
                  <circle cx="10.8" cy="10.8" r="6.8" />
                  <path d="m16 16 4.2 4.2" />
                </svg>
                Search stays
              </>
            )}
            </button>
            {loading && (
              <button
                className="cancel-button"
                type="button"
                onClick={() => activeSearch.current?.abort()}
              >
                Cancel
              </button>
            )}
          </div>
        </form>

        {error && (
          <div className="message error-message" role="alert">
            <span aria-hidden="true">!</span>
            {error}
          </div>
        )}

        {result && (
          <article className="result-card" aria-live="polite">
            <div className="result-icon" aria-hidden="true">✦</div>
            <div className="result-details">
              <p className="eyebrow">Best available rate</p>
              <h3>{result.bestOffer.name}</h3>
              <p className="supplier-label">Offered by {result.bestOffer.supplier}</p>
            </div>
            <div className="result-price">
              <span>from</span>
              <strong>
                {new Intl.NumberFormat("en-US", {
                  style: "currency",
                  currency: "USD",
                  maximumFractionDigits: 0
                }).format(result.bestOffer.price)}
              </strong>
              <small>per night</small>
            </div>
          </article>
        )}

        <p className="fine-print">
          Sample rates are provided by mock hotel partners for demonstration.
        </p>
      </section>

      <footer className="footer">
        <span>Good trips begin with a better rate.</span>
        <span>Rates compared thoughtfully <span aria-hidden="true">✳</span></span>
      </footer>
    </main>
  );
}
