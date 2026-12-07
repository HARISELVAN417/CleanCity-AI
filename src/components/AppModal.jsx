import { useEffect } from 'react';

export default function AppModal({
  show,
  title,
  onClose,
  children,
  footer,
  size = 'md',
}) {
  useEffect(() => {
    if (!show) return undefined;

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [show, onClose]);

  if (!show) {
    return null;
  }

  const sizeClass =
    size === 'lg' ? 'modal-lg' : size === 'sm' ? 'modal-sm' : '';

  return (
    <>
      <div
        className="modal-backdrop fade show"
        onClick={onClose}
        aria-hidden="true"
      />
      <div
        className="modal fade show d-block"
        tabIndex="-1"
        role="dialog"
        aria-modal="true"
        onClick={(event) => {
          if (event.target === event.currentTarget) {
            onClose();
          }
        }}
      >
        <div className={`modal-dialog modal-dialog-centered ${sizeClass}`}>
          <div className="modal-content border-0 shadow">
            <div className="modal-header border-bottom">
              <h2 className="modal-title h6 fw-bold mb-0">{title}</h2>
              <button
                type="button"
                className="btn-close"
                aria-label="Close"
                onClick={onClose}
              />
            </div>
            <div className="modal-body">{children}</div>
            {footer && (
              <div className="modal-footer cc-modal-footer">{footer}</div>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
