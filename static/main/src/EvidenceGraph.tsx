/**
 * Evidence graph (FR-4): release work items -> pull requests -> deployments,
 * with other teams' blockers on the left. Nodes with gaps get a ring AND a
 * text badge (rule ids), so color is never the only signal. Nodes are
 * keyboard-focusable buttons; a list view is the accessible alternative.
 *
 * Positions use SVG attributes (x, y, transform), not style attributes, so
 * the page needs no 'unsafe-inline' style permission.
 */
import React, { useMemo, useState } from 'react';
import type { EvidenceBundle, Gap } from '../../../src/domain/types';
import { clip, count, RULE_TITLES, SEVERITY_TEXT } from './format';
import { buildGraph, type GraphNode } from './graphModel';
import { ExternalLink } from './ExternalLink';

const COL_W = 250;
const NODE_W = 214;
const NODE_H = 48;
const ROW_H = 60;
const TOP = 34;
const COLUMN_TITLES = ['Other teams', 'Work items', 'Pull requests', 'Deployments'];

const x = (column: number) => column * COL_W + 8;
const y = (row: number) => TOP + row * ROW_H;

function edgePath(from: GraphNode, to: GraphNode): string {
  const x1 = x(from.column) + NODE_W;
  const y1 = y(from.row) + NODE_H / 2;
  const x2 = x(to.column);
  const y2 = y(to.row) + NODE_H / 2;
  const mid = (x1 + x2) / 2;
  return `M ${x1} ${y1} C ${mid} ${y1}, ${mid} ${y2}, ${x2} ${y2}`;
}

function nodeAria(n: GraphNode): string {
  const problems = n.ruleIds.length ? `, ${count(n.gapIds.length, 'gap')}: ${n.ruleIds.map((r) => RULE_TITLES[r]).join(', ')}` : ', no gaps';
  return `${n.label}, ${n.sublabel}${problems}`;
}

export function EvidenceGraph({ bundle, gaps }: { bundle: EvidenceBundle; gaps: Gap[] }) {
  const model = useMemo(() => buildGraph(bundle, gaps), [bundle, gaps]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [mode, setMode] = useState<'graph' | 'list'>('graph');
  const byId = useMemo(() => new Map(model.nodes.map((n) => [n.id, n])), [model]);
  const selected = selectedId ? byId.get(selectedId) : undefined;
  const selectedGaps = selected ? gaps.filter((g) => selected.gapIds.includes(g.id)) : [];
  const connected = useMemo(() => {
    if (!selectedId) return new Set<string>();
    return new Set(model.edges.filter((e) => e.from === selectedId || e.to === selectedId).map((e) => e.id));
  }, [model, selectedId]);

  if (model.nodes.length === 0) {
    return <p className="muted">No work items in this release yet.</p>;
  }

  const width = 4 * COL_W;
  const height = TOP + model.rows * ROW_H;

  return (
    <section className="card" aria-labelledby="graph-title">
      <div className="row spread">
        <h2 id="graph-title">Evidence graph</h2>
        <div className="segmented" role="group" aria-label="View">
          <button className={mode === 'graph' ? 'is-active' : ''} aria-pressed={mode === 'graph'} onClick={() => setMode('graph')}>
            Graph
          </button>
          <button className={mode === 'list' ? 'is-active' : ''} aria-pressed={mode === 'list'} onClick={() => setMode('list')}>
            List
          </button>
        </div>
      </div>

      {mode === 'graph' ? (
        <>
          <div className="legend" aria-hidden="true">
            <span className="legend-item"><span className="swatch swatch--blocker" /> Blocker</span>
            <span className="legend-item"><span className="swatch swatch--warning" /> Warning</span>
            <span className="legend-item"><span className="swatch swatch--ok" /> No gaps</span>
            <span className="legend-item">Click a node for details. Rings carry the rule id.</span>
          </div>
          <div className="graph-scroll">
            <svg
              className="graph"
              width={width}
              height={height}
              viewBox={`0 0 ${width} ${height}`}
              role="group"
              aria-label={`Evidence graph: ${count(model.nodes.length, 'node')}`}
            >
              {COLUMN_TITLES.map((title, column) => (
                <text key={title} className="col-title" x={x(column)} y={18}>
                  {title}
                </text>
              ))}
              {model.edges.map((e) => {
                const from = byId.get(e.from)!;
                const to = byId.get(e.to)!;
                return (
                  <path
                    key={e.id}
                    d={edgePath(from, to)}
                    className={`edge edge--${e.kind}${connected.has(e.id) ? ' is-connected' : ''}`}
                  />
                );
              })}
              {model.nodes.map((n) => {
                const classes = [
                  'node',
                  `node--${n.kind}`,
                  n.severity ? `node--${n.severity}` : 'node--ok',
                  n.id === selectedId ? 'is-selected' : '',
                ].join(' ');
                return (
                  <g
                    key={n.id}
                    className={classes}
                    transform={`translate(${x(n.column)}, ${y(n.row)})`}
                    tabIndex={0}
                    role="button"
                    aria-label={nodeAria(n)}
                    aria-pressed={n.id === selectedId}
                    onClick={() => setSelectedId(n.id === selectedId ? null : n.id)}
                    onKeyDown={(ev) => {
                      if (ev.key === 'Enter' || ev.key === ' ') {
                        ev.preventDefault();
                        setSelectedId(n.id === selectedId ? null : n.id);
                      }
                    }}
                  >
                    <title>{`${n.label}: ${n.sublabel}`}</title>
                    <rect className="node-box" width={NODE_W} height={NODE_H} rx={6} />
                    <text className="node-label" x={10} y={19}>
                      {clip(n.label, 22)}
                    </text>
                    <text className="node-sub" x={10} y={36}>
                      {clip(n.sublabel, 32)}
                    </text>
                    {n.ruleIds.length > 0 && (
                      <g transform={`translate(${NODE_W - 8}, 0)`}>
                        <rect className="node-badge" x={-44} y={-9} width={52} height={18} rx={9} />
                        <text className="node-badge-text" x={-18} y={4} textAnchor="middle">
                          {clip(n.ruleIds.join(' '), 8)}
                        </text>
                      </g>
                    )}
                  </g>
                );
              })}
            </svg>
          </div>
          {selected && (
            <div className="node-detail" aria-live="polite">
              <div className="row spread">
                <strong>
                  {selected.label} · {selected.sublabel}
                </strong>
                {selected.url && (
                  <ExternalLink href={selected.url}>
                    Open source ↗
                  </ExternalLink>
                )}
              </div>
              {selectedGaps.length === 0 ? (
                <p className="muted">No gaps on this node.</p>
              ) : (
                <ul className="plain">
                  {selectedGaps.map((g) => (
                    <li key={g.id}>
                      <span className={`pill pill--${g.severity}`}>{SEVERITY_TEXT[g.severity]}</span> {g.title}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </>
      ) : (
        <EvidenceList bundle={bundle} gaps={gaps} />
      )}
    </section>
  );
}

/** Accessible table alternative to the graph. */
function EvidenceList({ bundle, gaps }: { bundle: EvidenceBundle; gaps: Gap[] }) {
  return (
    <table className="table">
      <caption className="sr-only">Work items with their pull requests, deployments and gaps</caption>
      <thead>
        <tr>
          <th scope="col">Work item</th>
          <th scope="col">Status</th>
          <th scope="col">Pull requests</th>
          <th scope="col">Deployments</th>
          <th scope="col">Gaps</th>
        </tr>
      </thead>
      <tbody>
        {bundle.workItems.map((item) => {
          const prs = bundle.pullRequests.filter((p) => p.workItemKeys.includes(item.key));
          const deploys = bundle.deployments.filter((d) => d.workItemKeys.includes(item.key));
          const itemGaps = gaps.filter((g) => g.workItemKeys.includes(item.key));
          return (
            <tr key={item.key}>
              <td>
                {item.url ? (
                  <ExternalLink href={item.url}>
                    {item.key}
                  </ExternalLink>
                ) : (
                  item.key
                )}{' '}
                {item.summary}
              </td>
              <td>{item.status}</td>
              <td>
                {prs.length === 0
                  ? '—'
                  : prs.map((p) => (
                      <div key={p.id}>
                        <ExternalLink href={p.url}>
                          {p.displayId ?? p.title}
                        </ExternalLink>{' '}
                        ({p.state})
                      </div>
                    ))}
              </td>
              <td>{deploys.length === 0 ? '—' : deploys.map((d) => <div key={d.id}>{`${d.environment}: ${d.state}`}</div>)}</td>
              <td>
                {itemGaps.length === 0
                  ? 'None'
                  : itemGaps.map((g) => (
                      <div key={g.id}>
                        <span className={`pill pill--${g.severity}`}>{g.ruleId}</span> {RULE_TITLES[g.ruleId]}
                      </div>
                    ))}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}
