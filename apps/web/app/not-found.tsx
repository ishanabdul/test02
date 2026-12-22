import Link from "next/link";

export default function NotFound() {
  return (
    <div className="auth-page">
      <div className="empty">
        <div className="empty__title">Page not found</div>
        <p>
          The page may have moved, or you may not have access to it.{" "}
          <Link href="/branches">Go to branches</Link>
        </p>
      </div>
    </div>
  );
}
