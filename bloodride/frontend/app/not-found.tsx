import Link from "next/link";
import Bilingual from "@/components/bilingual";

export default function NotFound() {
  return (
    <main className="container narrow stack">
      <Bilingual as="h1" en="This page does not exist" bn="এই পাতাটি নেই" />
      <Bilingual
        as="p"
        className="lead"
        en="The link may be mistyped or old."
        bn="লিংকটি ভুল লেখা হয়ে থাকতে পারে, অথবা পুরোনো।"
      />
      <div className="row">
        <Link className="btn red" href="/request">
          <Bilingual en="Request blood" bn="রক্তের আবেদন করুন" />
        </Link>
        <Link className="btn ghost" href="/">
          <Bilingual en="Go to the home page" bn="প্রথম পাতায় যান" />
        </Link>
      </div>
    </main>
  );
}
