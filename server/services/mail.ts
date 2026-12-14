export async function sendMail(to: string, subject: string, text: string): Promise<boolean> {
  const key = process.env.SENDGRID_API_KEY;
  const from = process.env.EMAIL_FROM;
  if (!key || !from || key.startsWith("your_")) return false;
  try {
    const response = await fetch("https://api.sendgrid.com/v3/mail/send", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${key}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      personalizations: [{ to: [{ email: to }] }],
      from: { email: from },
      subject,
      content: [{ type: "text/plain", value: text }],
    }),
    });
    if (!response.ok) {
      console.error("[mail] SendGrid request failed", response.status);
      return false;
    }
    return true;
  } catch (error) {
    console.error("[mail] SendGrid request failed", error);
    return false;
  }
}
