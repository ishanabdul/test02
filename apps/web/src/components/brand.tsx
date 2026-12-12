export function Brandmark({ withText = true }: { withText?: boolean }) {
  return (
    <div className="brandmark">
      <span className="brandmark__belt" aria-hidden="true" />
      {withText ? (
        <span className="brandmark__text">
          Red Belt Academy<small>ERP</small>
        </span>
      ) : null}
    </div>
  );
}
