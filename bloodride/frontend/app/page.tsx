import Link from "next/link";

// One question, three doors. Five desks and two apps tell one story, but a visitor only needs to
// recognise themselves on this page: a family in a hurry, a donor, or a blood bank. Everything for
// our own team sits quietly in the footer.

const DOORS = [
  {
    href: "/request",
    label: "I need blood",
    who: "For a patient's family",
    what: "Send the doctor's slip. The hospital checks it, then we find a donor near you and bring them to the blood bank.",
    cta: "Request blood",
    red: true,
  },
  {
    href: "/donor",
    label: "I give blood",
    who: "For donors",
    what: "An alert only when your blood group is needed, near you, past your 90-day rest, and inside the limits you set.",
    cta: "Open my page",
    red: false,
  },
  {
    href: "/staff",
    label: "I work at a hospital",
    who: "For blood bank staff",
    what: "Look at the slip, approve it, then run the counter: arrival code, and one of three outcome buttons.",
    cta: "Staff sign in",
    red: false,
  },
];

const STEPS = [
  "A family sends a request with a photo of the doctor's slip.",
  "The blood bank approves it. No donor hears about it before that.",
  "The nearest eligible donors are alerted, and the first to say yes is theirs.",
  "A rider collects the donor, stays with them, and brings them home.",
];

export default function Home() {
  return (
    <>
      <section className="hero">
        <div className="container">
          <p className="label">Dhaka · Blood is always free</p>
          <h1>
            What do you <span className="red">need?</span>
          </h1>
          <p className="lead">
            We move blood donors to the hospital and back, so a willing donor never drops out
            because of traffic, cost or confusion.
          </p>
        </div>
      </section>

      <section style={{ padding: "0 0 64px" }}>
        <div className="container">
          <div className="grid three">
            {DOORS.map((d) => (
              <div className="step-card" key={d.href} style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                <span className="label" style={{ marginBottom: 0 }}>{d.who}</span>
                <h3 style={{ fontSize: "1.5rem", margin: 0 }}>{d.label}</h3>
                <p style={{ margin: 0, flex: 1 }}>{d.what}</p>
                <Link className={d.red ? "btn red" : "btn"} href={d.href} style={{ marginTop: 8, textAlign: "center" }}>
                  {d.cta}
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      <section style={{ background: "var(--gray)", padding: "64px 0" }}>
        <div className="container">
          <p className="label">How it works</p>
          <h2 style={{ fontSize: "clamp(1.6rem, 3vw, 2.4rem)", maxWidth: 720, marginBottom: 28 }}>
            Four steps, and the donor&rsquo;s only job is to give blood.
          </h2>
          <ol style={{ listStyle: "none", padding: 0, display: "grid", gap: 14, maxWidth: 760 }}>
            {STEPS.map((step, i) => (
              <li key={step} style={{ display: "flex", gap: 14, alignItems: "baseline" }}>
                <span className="num" style={{ minWidth: 26 }}>{i + 1}</span>
                <span className="lead" style={{ margin: 0 }}>{step}</span>
              </li>
            ))}
          </ol>
          <p className="small" style={{ marginTop: 26, maxWidth: 720 }}>
            Blood is always free. A donor pays nothing, and nobody is paid for blood. The family pays for
            the ride, and the hospital does every medical test.
          </p>
        </div>
      </section>
    </>
  );
}
