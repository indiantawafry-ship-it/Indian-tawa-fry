// Shown the moment a menu item is clicked, while the next screen loads (the sidebar stays).
export default function Loading() {
  return (
    <div className="loading-center" role="status" aria-label="Loading">
      <div className="spinner" />
    </div>
  );
}
