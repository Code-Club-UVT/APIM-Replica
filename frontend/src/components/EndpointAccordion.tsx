import { useState } from 'react';
import { api } from '../api/client';
import { OpenApiEndpoint } from '../types';
import { formatResponseBody, getErrorMessage } from '../utils';

interface EndpointRowProps {
  endpoint: OpenApiEndpoint;
  apiName: string;
}

function EndpointRow({ endpoint, apiName }: EndpointRowProps) {
  const [open, setOpen] = useState(false);
  const [paramValues, setParamValues] = useState<Record<string, string>>({});
  const [manualPathVars, setManualPathVars] = useState<{ key: string; value: string }[]>([]);
  const [body, setBody] = useState(() => endpoint.bodyExample ?? '');
  const [headers, setHeaders] = useState<{ key: string; value: string }[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<{ status: number; body: string } | null>(null);

  const pathParams = endpoint.parameters.filter((p) => p.in === 'path');
  const queryParams = endpoint.parameters.filter((p) => p.in === 'query');

  function buildPath(): string {
    let path = endpoint.path;
    for (const p of pathParams) {
      path = path.split(`{${p.name}}`).join(encodeURIComponent(paramValues[p.name] ?? ''));
    }
    for (const pv of manualPathVars) {
      const key = pv.key.trim();
      if (key) path = path.split(`{${key}}`).join(encodeURIComponent(pv.value));
    }
    const query = queryParams
      .filter((p) => paramValues[p.name]?.trim())
      .map((p) => `${encodeURIComponent(p.name)}=${encodeURIComponent(paramValues[p.name])}`)
      .join('&');
    return query ? `${path}?${query}` : path;
  }

  async function send() {
    setError('');
    if (endpoint.hasBody && body.trim()) {
      try {
        JSON.parse(body);
      } catch {
        setError('Body is not valid JSON.');
        return;
      }
    }

    const headerMap: Record<string, string> = {};
    for (const h of headers) {
      if (h.key.trim()) headerMap[h.key.trim()] = h.value;
    }
    if (endpoint.hasBody && body.trim() && !Object.keys(headerMap).some((k) => k.toLowerCase() === 'content-type')) {
      headerMap['Content-Type'] = 'application/json';
    }

    setBusy(true);
    try {
      const res = await api.proxyRequest(apiName, buildPath(), {
        method: endpoint.method,
        body: endpoint.hasBody ? body.trim() || undefined : undefined,
        headers: headerMap,
      });
      if (res.status === 429) {
        setError('Rate limit (429). Try again in 10 seconds.');
        setResult(null);
        return;
      }
      setResult({ status: res.status, body: formatResponseBody(res.body) });
    } catch (err) {
      setError(getErrorMessage(err, 'Something went wrong.'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="endpoint-item">
      <button type="button" className="endpoint-summary" onClick={() => setOpen((o) => !o)}>
        <span className={`method-tag method-${endpoint.method.toLowerCase()}`}>{endpoint.method}</span>
        <span className="endpoint-path">{endpoint.path}</span>
        <span className="endpoint-desc">{endpoint.summary ?? ''}</span>
        <span className="endpoint-chevron">{open ? '▲' : '▼'}</span>
      </button>

      {open && (
        <div className="endpoint-panel">
          <div className="param-group">
            <p className="hint">Path variables</p>
            {pathParams.map((p) => (
              <label key={p.name} className="param-row">
                <span>
                  {p.name}
                  {p.required ? ' *' : ''}
                </span>
                <input
                  value={paramValues[p.name] ?? ''}
                  onChange={(e) => setParamValues((v) => ({ ...v, [p.name]: e.target.value }))}
                />
              </label>
            ))}
            {manualPathVars.map((pv, i) => (
              <div key={i} className="playground-header-row">
                <input
                  placeholder="Variable name"
                  value={pv.key}
                  onChange={(e) =>
                    setManualPathVars((prev) => prev.map((row, idx) => (idx === i ? { ...row, key: e.target.value } : row)))
                  }
                />
                <input
                  placeholder="Value"
                  value={pv.value}
                  onChange={(e) =>
                    setManualPathVars((prev) =>
                      prev.map((row, idx) => (idx === i ? { ...row, value: e.target.value } : row)),
                    )
                  }
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setManualPathVars((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  Remove
                </button>
              </div>
            ))}
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => setManualPathVars((prev) => [...prev, { key: '', value: '' }])}
            >
              Add path variable
            </button>
          </div>

          {queryParams.length > 0 && (
            <div className="param-group">
              <p className="hint">Query parameters</p>
              {queryParams.map((p) => (
                <label key={p.name} className="param-row">
                  <span>
                    {p.name}
                    {p.required ? ' *' : ''}
                  </span>
                  <input
                    value={paramValues[p.name] ?? ''}
                    onChange={(e) => setParamValues((v) => ({ ...v, [p.name]: e.target.value }))}
                  />
                </label>
              ))}
            </div>
          )}

          <div className="param-group">
            <p className="hint">Headers</p>
            {headers.map((h, i) => (
              <div key={i} className="playground-header-row">
                <input
                  placeholder="Header name"
                  value={h.key}
                  onChange={(e) =>
                    setHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, key: e.target.value } : row)))
                  }
                />
                <input
                  placeholder="Value"
                  value={h.value}
                  onChange={(e) =>
                    setHeaders((prev) => prev.map((row, idx) => (idx === i ? { ...row, value: e.target.value } : row)))
                  }
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={() => setHeaders((prev) => prev.filter((_, idx) => idx !== i))}
                >
                  Remove
                </button>
              </div>
            ))}
            <button type="button" className="btn btn-secondary" onClick={() => setHeaders((prev) => [...prev, { key: '', value: '' }])}>
              Add header
            </button>
          </div>

          {endpoint.hasBody && (
            <div className="param-group">
              <p className="hint">Body (JSON)</p>
              <textarea rows={6} placeholder='{"key": "value"}' value={body} onChange={(e) => setBody(e.target.value)} />
            </div>
          )}

          {error && <div className="alert alert-error">{error}</div>}

          <button type="button" className="btn btn-primary" disabled={busy} onClick={send}>
            {busy ? '...' : 'Try it out'}
          </button>

          {result && (
            <>
              <p className="hint" style={{ marginTop: 12 }}>
                HTTP {result.status}
              </p>
              <pre className="response-box">{result.body || '(empty)'}</pre>
            </>
          )}
        </div>
      )}
    </div>
  );
}

interface EndpointAccordionProps {
  endpoints: OpenApiEndpoint[];
  apiName: string;
}

export function EndpointAccordion({ endpoints, apiName }: EndpointAccordionProps) {
  if (endpoints.length === 0) return <p className="muted">None.</p>;

  return (
    <div className="endpoint-list">
      {endpoints.map((ep) => (
        <EndpointRow key={`${ep.method}${ep.path}`} endpoint={ep} apiName={apiName} />
      ))}
    </div>
  );
}
