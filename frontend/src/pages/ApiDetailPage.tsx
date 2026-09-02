import { FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { api } from '../api/client';
import { EndpointAccordion } from '../components/EndpointAccordion';
import { HealthBadge } from '../components/HealthBadge';
import {
  ApiDetail,
  OpenApiEndpoint,
  SchemaDiff,
  SchemaVersion,
  formatDate,
  parseEndpoints,
} from '../types';
import { getErrorMessage } from '../utils';

export function ApiDetailPage() {
  const apiId = Number(useParams().id);
  const navigate = useNavigate();

  const [detail, setDetail] = useState<ApiDetail | null>(null);
  const [versions, setVersions] = useState<SchemaVersion[]>([]);
  const [endpoints, setEndpoints] = useState<OpenApiEndpoint[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [info, setInfo] = useState('');

  const [busy, setBusy] = useState<'refresh' | 'delete' | 'diff' | 'ask' | null>(null);
  const [diffFrom, setDiffFrom] = useState('1');
  const [diffTo, setDiffTo] = useState('1');
  const [diff, setDiff] = useState<SchemaDiff | null>(null);
  const [question, setQuestion] = useState('');
  const [answer, setAnswer] = useState('');

  async function load() {
    if (!Number.isFinite(apiId)) {
      setError('Invalid ID.');
      setLoading(false);
      return;
    }
    setLoading(true);
    setError('');
    try {
      const [d, v] = await Promise.all([api.getApi(apiId), api.getVersions(apiId)]);
      setDetail(d);
      setVersions(v);
      setEndpoints(parseEndpoints(d.schema));
      if (v.length >= 2) {
        setDiffFrom(String(v[1].versionNumber));
        setDiffTo(String(v[0].versionNumber));
      }
    } catch (err) {
      setError(getErrorMessage(err, 'API not found.'));
      setDetail(null);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, [apiId]);

  async function run<T>(action: typeof busy, fn: () => Promise<T>, onOk?: (r: T) => void) {
    setBusy(action);
    setError('');
    try {
      const result = await fn();
      onOk?.(result);
    } catch (err) {
      setError(getErrorMessage(err, 'Something went wrong.'));
    } finally {
      setBusy(null);
    }
  }

  if (loading) return <p className="muted">Loading...</p>;
  if (!detail) {
    return (
      <>
        <div className="alert alert-error">{error}</div>
        <Link to="/">← Back to catalog</Link>
      </>
    );
  }

  const proxyBase = `/proxy/${detail.name.toLowerCase()}`;

  return (
    <>
      <p className="breadcrumb">
        <Link to="/">APIs</Link> / {detail.name}
      </p>
      <header className="page-header">
        <h1>{detail.name}</h1>
      </header>

      {error && <div className="alert alert-error">{error}</div>}
      {info && <div className="alert alert-success">{info}</div>}

      <div className="toolbar">
        <button
          type="button"
          className="btn btn-secondary"
          disabled={busy !== null}
          onClick={() =>
            run('refresh', () => api.refreshSchema(apiId), (r) => {
              setInfo(r.message);
              load();
            })
          }
        >
          {busy === 'refresh' ? '...' : 'Refresh schema'}
        </button>
        <button
          type="button"
          className="btn btn-danger"
          disabled={busy !== null}
          onClick={() => {
            if (!confirm(`Delete "${detail.name}"?`)) return;
            run('delete', () => api.deleteApi(apiId), () => navigate('/'));
          }}
        >
          {busy === 'delete' ? '...' : 'Delete'}
        </button>
      </div>

      <section className="panel">
        <h2>Overview</h2>
        <dl className="meta-grid">
          <div>
            <dt>Type</dt>
            <dd>{detail.type.toUpperCase()}</dd>
          </div>
          <div>
            <dt>Health</dt>
            <dd>
              <HealthBadge status={detail.healthStatus} />
            </dd>
          </div>
          <div>
            <dt>Base URL</dt>
            <dd>{detail.baseUrl}</dd>
          </div>
          <div>
            <dt>Schema URL</dt>
            <dd>{detail.schemaUrl ?? '—'}</dd>
          </div>
          <div>
            <dt>Health check</dt>
            <dd>{detail.healthCheckUrl ?? detail.baseUrl}</dd>
          </div>
          <div>
            <dt>Latency</dt>
            <dd>{detail.lastLatencyMs != null ? `${detail.lastLatencyMs} ms` : '—'}</dd>
          </div>
          <div>
            <dt>Last checked</dt>
            <dd>{formatDate(detail.lastCheckedAt)}</dd>
          </div>
          <div>
            <dt>Proxy</dt>
            <dd>
              {proxyBase}/{'{path}'}
            </dd>
          </div>
        </dl>
      </section>

      <section className="panel">
        <h2>Endpoints ({endpoints.length})</h2>
        <p className="hint">Via proxy · max 5 req / 10s · auto 10s wait on 429. Click an endpoint to try it out.</p>
        <EndpointAccordion endpoints={endpoints} apiName={detail.name} />
      </section>

      <section className="panel">
        <h2>Versions</h2>
        {versions.length === 0 ? (
          <p className="muted">No versions.</p>
        ) : (
          <table className="data-table">
            <thead>
              <tr>
                <th>#</th>
                <th>Date</th>
                <th>Bytes</th>
              </tr>
            </thead>
            <tbody>
              {versions.map((v) => (
                <tr key={v.versionNumber}>
                  <td>v{v.versionNumber}</td>
                  <td>{formatDate(v.fetchedAt)}</td>
                  <td>{v.sizeBytes.toLocaleString('en-US')}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}

        {versions.length >= 2 && (
          <form
            className="diff-form"
            onSubmit={(e: FormEvent) => {
              e.preventDefault();
              run('diff', () => api.getDiff(apiId, Number(diffFrom), Number(diffTo)), setDiff);
            }}
          >
            <label>
              From
              <input type="number" min={1} value={diffFrom} onChange={(e) => setDiffFrom(e.target.value)} />
            </label>
            <label>
              To
              <input type="number" min={1} value={diffTo} onChange={(e) => setDiffTo(e.target.value)} />
            </label>
            <button type="submit" className="btn btn-secondary" disabled={busy !== null}>
              {busy === 'diff' ? '...' : 'Diff'}
            </button>
          </form>
        )}

        {diff && (
          <div className="diff-result">
            <p>
              v{diff.from} → v{diff.to}, {diff.unchanged} unchanged
            </p>
            {diff.added.length > 0 && (
              <ul className="diff-added">
                {diff.added.map((x) => (
                  <li key={x}>+ {x}</li>
                ))}
              </ul>
            )}
            {diff.removed.length > 0 && (
              <ul className="diff-removed">
                {diff.removed.map((x) => (
                  <li key={x}>- {x}</li>
                ))}
              </ul>
            )}
            {diff.added.length === 0 && diff.removed.length === 0 && <p className="muted">No differences.</p>}
          </div>
        )}
      </section>

      <section className="panel">
        <h2>AI Assistant</h2>
        <p className="hint">First request may take up to 2 minutes.</p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!question.trim()) return;
            run('ask', () => api.ask(apiId, question.trim()), (r) => setAnswer(r.answer));
          }}
        >
          <textarea value={question} onChange={(e) => setQuestion(e.target.value)} required />
          <button type="submit" className="btn btn-primary" disabled={busy !== null}>
            {busy === 'ask' ? '...' : 'Ask'}
          </button>
        </form>
        {answer && <pre className="answer-box">{answer}</pre>}
      </section>
    </>
  );
}
