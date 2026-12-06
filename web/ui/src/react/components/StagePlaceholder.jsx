/**
 * Stands in for a screen that has not been ported to the React entry yet.
 * The Preact build still serves every page in the packaged app, so this is
 * only ever reached in the staged preview.
 */
export function StagePlaceholder({ title }) {
  return (
    <section className="card table-card">
      <header className="table-card-header">
        <h2 className="table-title">{title}</h2>
      </header>
      <div style={{ padding: "var(--space-5)", color: "var(--text-secondary)", lineHeight: 1.6 }}>
        <p>
          This screen has not been ported to the React entry yet. It is still
          served by the Preact build in the packaged application.
        </p>
        <p style={{ marginTop: "var(--space-3)" }}>
          Overview, the shell, and the navigation are the current migration
          slice.
        </p>
      </div>
    </section>
  );
}
