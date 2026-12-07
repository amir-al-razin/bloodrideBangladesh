import Link from "next/link";

// The questions a family actually asks, answered with what the system does today.
// Every sentence here has to stay true: if a rule changes, this page changes with it, and
// scripts/contract_check.sh is the thing that fails when a promise like "no phone numbers" is broken.

const FAQS: { q: string; a: string; href?: string; link?: string }[] = [
  {
    q: "What is BloodRide?",
    a: "A blood donation service in Dhaka that moves the donor, not just the request. A hospital approves a request, we find an eligible donor near it, and a rider brings that donor to the blood bank and takes them home again.",
    href: "/request",
    link: "I need blood",
  },
  {
    q: "Does my family need an account?",
    a: "No. Send the request with a name, a mobile number and a photo of the doctor's slip, and follow it on a private link. The link is the only thing you need to keep.",
  },
  {
    q: "Why do you need the doctor's slip?",
    a: "Because no donor should ever be called out for a request that is not real. Blood bank staff look at the slip and approve it before a single donor is alerted, and the same photo cannot be sent twice.",
  },
  {
    q: "Who gets alerted?",
    a: "Donors with the right blood group, inside the distance they chose, available that day, and past their 90-day rest. Their own limits decide how often and how far, and quiet hours are respected except for a true emergency.",
  },
  {
    q: "Is my phone number shown to anyone?",
    a: "Never to the patient's family. Families and donors coordinate through short masked messages that close when the donation is done, or an Ops call relay. If you choose an escorted ride, only your assigned vetted rider sees a pickup-only Call button while heading to pick you up, and it disappears automatically the moment pickup is confirmed.",
  },
  {
    q: "How does the 90-day rest work?",
    a: "Every donation, whether through us or reported by the donor, sets the next date the donor may give. The database itself refuses an alert before that date, so nobody has to remember it.",
  },
  {
    q: "Who pays for the ride?",
    a: "The patient's family pays the fare for the trip, and the donor pays nothing, ever. Blood is always free: we do not sell blood and nobody is paid for giving it.",
    href: "/request",
    link: "What a request costs",
  },
  {
    q: "What does the hospital do, and what do you not do?",
    a: "The hospital does every medical test, the screening, and the donation itself. We do transport, escort and care. We never approve a request ourselves, never type a reason next to a medical result, and never take a decision that belongs to a doctor.",
  },
  {
    q: "What happens if I say yes and then cannot come?",
    a: "Tell us from the alert screen. The request goes back to the search and a backup donor is asked, and the rider is told at once so nobody waits on the street. Saying no costs you nothing and needs no reason.",
  },
  {
    q: "What happens after I donate?",
    a: "Twenty minutes of rest with juice at the counter, then a booked ride home. A certificate and an attendance letter sit on your page, and the next day the app asks how you feel. If you answer that you do not feel well, our team calls you.",
  },
];

export default function FaqPage() {
  return (
    <main className="container narrow">
      <p className="label">Questions</p>
      <h1>Before you ask</h1>
      <p className="lead">
        The short answers to what families and donors ask first. If something here disagrees with what the
        system does, the system is wrong, and we want to hear it.
      </p>

      <div className="stack" style={{ marginTop: 28 }}>
        {FAQS.map((item) => (
          <details key={item.q} className="card">
            <summary style={{ cursor: "pointer", fontWeight: 600 }}>{item.q}</summary>
            <p style={{ marginTop: 10 }}>{item.a}</p>
            {item.href && (
              <Link className="btn ghost sm" href={item.href} style={{ marginTop: 10 }}>
                {item.link}
              </Link>
            )}
          </details>
        ))}
      </div>

      <div className="spread" style={{ marginTop: 32 }}>
        <span className="small">Still unsure? Call the number on your hospital&rsquo;s card.</span>
        <Link className="btn red" href="/request">Request blood</Link>
      </div>
    </main>
  );
}
