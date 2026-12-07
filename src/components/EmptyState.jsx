export default function EmptyState({
  icon: Icon,
  title,
  description,
  action,
}) {
  return (
    <div className="cc-empty-state">
      {Icon && (
        <div className="cc-empty-icon">
          <Icon size={22} strokeWidth={1.8} />
        </div>
      )}
      <h2 className="h6 fw-semibold mb-1">{title}</h2>
      <p
        className="text-secondary mb-0"
        style={{ maxWidth: '460px', fontSize: '0.88rem' }}
      >
        {description}
      </p>
      {action && <div className="mt-3">{action}</div>}
    </div>
  );
}
