import Link from "next/link";
import { requestPasswordReset } from "./actions";
import styles from "../login.module.css";

const texts = {
  nl: {
    title: "Wachtwoord vergeten",
    intro: "Vul je e-mailadres in. Je krijgt een mail met een link om een nieuw wachtwoord te kiezen.",
    email: "E-mailadres",
    button: "Stuur de link",
    sent: "Als dit e-mailadres bij ons bekend is, is er nu een mail onderweg. Kijk ook in je spam.",
    back: "Terug naar inloggen",
  },
  en: {
    title: "Forgot your password",
    intro: "Enter your email address. We will send you a link to choose a new password.",
    email: "Email address",
    button: "Send the link",
    sent: "If this email address is known to us, an email is on its way. Please also check your spam folder.",
    back: "Back to sign in",
  },
};

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ verstuurd?: string; lang?: string; bedrijf?: string }>;
}) {
  const params = await searchParams;
  const language = params.lang === "en" ? "en" : "nl";
  const t = texts[language];

  return (
    <main className={styles.page}>
      <section className={styles.brand}>
        <img src="/stitch-logo.png" alt="STiTch Fashion ERP" />
        <h1>STiTch</h1>
        <p>Fashion ERP</p>
      </section>

      <section className={styles.card}>
        <h2>{t.title}</h2>
        {params.verstuurd ? (
          <p>{t.sent}</p>
        ) : (
          <>
            <p>{t.intro}</p>
            <form action={requestPasswordReset}>
              <input type="hidden" name="lang" value={language} />
              <input type="hidden" name="bedrijf" value={params.bedrijf ?? ""} />
              <label>
                <span>{t.email}</span>
                <input name="email" type="email" autoComplete="email" required />
              </label>
              <button type="submit">{t.button}</button>
            </form>
          </>
        )}
        <p style={{ marginTop: 16 }}>
          <Link href={params.bedrijf ? `/portal/${params.bedrijf}` : "/login"}>{t.back}</Link>
        </p>
      </section>
    </main>
  );
}
