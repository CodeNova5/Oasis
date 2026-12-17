/**
 * Stands in for a screen that has not been ported to the React entry yet.
 */
export function StagePlaceholder({ title }) {
  return (
    <section className="card table-card">
      <header className="table-card-header">
        <h2 className="table-title">{title}</h2>
      </header>
      <div style={{ padding: "var(--space-5)", color: "var(--text-secondary)", lineHeight: 1.6 }}>
        <p>
          This screen has not been ported to the React entry yet, so it is not
          available in the packaged application.
        </p>
        <p style={{ marginTop: "var(--space-3)" }}>
          Overview, Data Saver, Traffic history, Applications, and Rules are
          available today.
        </p>
      </div>
    </section>
  );
}
