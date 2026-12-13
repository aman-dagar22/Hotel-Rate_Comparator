import { useRef, useState, type FormEvent } from 'react';
import { SCENARIOS, type Scenario, type SearchResult } from '../../shared/types';
import { validateSearch } from '../../shared/validation';

const money = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
function dateAfter(days: number) {
  const d = new Date(); d.setDate(d.getDate() + days);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}
const statusLabel = { available: 'Rates received', empty: 'No rates returned', unavailable: 'Unavailable', timeout: 'Timed out' };
type ActiveRequest = { id: string; controller: AbortController; cancelPending?: boolean };

export default function App() {
  const [city, setCity] = useState('');
  const [checkIn, setCheckIn] = useState(() => dateAfter(1));
  const [checkOut, setCheckOut] = useState(() => dateAfter(2));
  const [scenario, setScenario] = useState<Scenario>('a-cheaper');
  const [loading, setLoading] = useState(false);
  const [result, setResult] = useState<SearchResult | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [searchedCity, setSearchedCity] = useState('');
  const active = useRef<ActiveRequest | null>(null);
  const [cancelling, setCancelling] = useState(false);

  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (active.current) return;
    setError(''); setNotice(''); setResult(null);
    let input;
    try { input = validateSearch({ city, checkIn, checkOut, scenario }); }
    catch (err) { setError(err instanceof Error ? err.message : 'Invalid search'); return; }
    const request: ActiveRequest = { id: crypto.randomUUID(), controller: new AbortController() };
    active.current = request; setLoading(true); setSearchedCity(input.city);
    try {
      const response = await fetch('/api/search-hotels', { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ ...input, requestId: request.id }), signal: request.controller.signal });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || 'Search service unavailable. Please try again.');
      if (!data) throw new Error('Invalid response from search service.');
      if (active.current === request && !request.cancelPending) setResult(data as SearchResult);
    } catch (err) {
      if (active.current === request && !request.controller.signal.aborted && !request.cancelPending) setError(err instanceof Error ? err.message : 'Search failed.');
    } finally {
      if (active.current === request && !request.cancelPending) { active.current = null; setLoading(false); setCancelling(false); }
    }
  }
  async function cancelSearch() {
    const request = active.current;
    if (!request || cancelling) return;
    request.cancelPending = true; setCancelling(true);
    try {
      // Explicit cancellation is independent of the browser/proxy disconnect behavior.
      const response = await fetch(`/api/search-hotels/${request.id}`, { method: 'DELETE', signal: AbortSignal.timeout(3000) });
      if (active.current !== request) return;
      setNotice(response.ok ? 'Cancellation requested. You can start a new search.' : 'Search stopped locally. Server cancellation could not be confirmed.');
    } catch {
      if (active.current === request) setNotice('Search stopped locally. Server cancellation could not be confirmed.');
    } finally {
      if (active.current === request) {
        request.controller.abort(); active.current = null; setLoading(false); setCancelling(false); setResult(null); setError('');
      }
    }
  }

  return <div className="app">
    <header className="nav"><div className="nav-inner"><a className="brand" href="/" aria-label="StayCompare home"><span className="brand-icon" aria-hidden="true">S</span>StayCompare</a><span className="nav-tag"><i/> Temporal-powered search</span></div></header>
    <main className="container">
      <section className="intro"><div className="eyebrow">HOTEL RATE COMPARATOR</div><h1>Find your stay.<br/><span>Get the better rate.</span></h1><p>Search two hotel suppliers at once and let us find the lowest available price — even when a supplier is slow or unavailable.</p></section>
      <section className="panel search-panel" aria-labelledby="search-title"><div className="panel-heading"><div><h2 id="search-title">Search hotels</h2><p>Enter your destination and travel dates.</p></div><span className="pill">2 suppliers</span></div>
        <form onSubmit={submit}>
          <fieldset disabled={loading}><div className="fields"><label>City<input value={city} onChange={e => setCity(e.target.value)} required maxLength={80} placeholder="e.g. New Delhi" autoComplete="address-level2"/></label><label>Check-in<input type="date" required value={checkIn} onChange={e => setCheckIn(e.target.value)}/></label><label>Check-out<input type="date" required value={checkOut} onChange={e => setCheckOut(e.target.value)} min={checkIn || undefined}/></label></div>
          <details className="demo"><summary>Developer demo scenarios</summary><label>Supplier behavior<select value={scenario} onChange={e => setScenario(e.target.value as Scenario)}>{SCENARIOS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}</select></label><p>Choose a scenario to reproduce failures, retries, empty results or cancellation.</p></details></fieldset>
          <div className="actions"><button className="primary" type="submit" disabled={loading}>{loading ? 'Comparing rates…' : 'Search hotels'} <span aria-hidden="true">→</span></button>{loading && <button className="secondary" type="button" disabled={cancelling} onClick={() => void cancelSearch()}>{cancelling ? 'Cancelling…' : 'Cancel search'}</button>}</div>
        </form>
      </section>
      <section className="results" aria-live="polite" aria-busy={loading}>
        {loading && <div className="panel state"><div className="spinner" aria-hidden="true"/><div><h2>Checking supplier rates</h2><p>Searching {searchedCity}. A slow supplier is given up to five seconds.</p></div></div>}
        {error && <div className="panel error" role="alert"><h2>Search could not be completed</h2><p>{error}</p></div>}
        {notice && <div className="panel state"><p>{notice}</p></div>}
        {result && <><div className="result-heading"><h2>Search results · {searchedCity}</h2><span>Mock rates · INR</span></div>
          {result.best ? <article className="panel offer"><div><div className="eyebrow">LOWEST AVAILABLE RATE</div><h2>{result.best.name}</h2><p>Supplier {result.best.supplier} · Hotel ID: {result.best.hotelId}</p></div><div className="price"><strong>{money.format(result.best.price)}</strong><span>per night</span></div></article> : <div className="panel state"><div><h2>No hotels found</h2><p>No supplier returned an available hotel for this search.</p></div></div>}
          <div className="supplier-grid">{result.suppliers.map(s => <div className="panel supplier" key={s.supplier}><div><strong>Supplier {s.supplier}</strong><p>{s.count} {s.count === 1 ? 'rate' : 'rates'} found</p></div><span className={`status ${s.status}`}>{statusLabel[s.status]}</span></div>)}</div>
          {result.suppliers.some(s => s.status === 'timeout' || s.status === 'unavailable') && <p className="partial">Partial result: at least one supplier could not be reached. Prices are compared only among available rates.</p>}</>}
      </section>
      <section className="features" aria-label="How the search works"><div><span>01</span><h3>Parallel search</h3><p>Both suppliers are queried simultaneously.</p></div><div><span>02</span><h3>Resilient workflows</h3><p>Automatic retries and independent deadlines.</p></div><div><span>03</span><h3>Clear comparison</h3><p>The cheapest returned hotel rate wins.</p></div></section>
    </main><footer>StayCompare · Full-stack Temporal demonstration · All prices are simulated.</footer>
  </div>;
}
