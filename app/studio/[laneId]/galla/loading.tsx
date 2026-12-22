import { GallaSkeleton } from "@/components/galla/Skeleton";

// The desk in its own shape while the server reads it: the heading and the tiles do not move when it lands.
export default function Loading() {
  return (
    <>
      <h1 className="mast text-4xl">Inbox</h1>
      <p className="mb-4 text-[var(--muted)]">Orders, bookings, questions and email sign-ups from your website, in one place.</p>
      <GallaSkeleton />
    </>
  );
}
