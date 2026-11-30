interface NetlifyEvent {
  httpMethod?: string;
}

export async function handler(_event: NetlifyEvent) {
  const apiKey = (process.env.GEMINI_API_KEY || '').trim().replace(/^["']|["']$/g, '').trim();
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ok: true,
      service: 'hilaac-health-study-suite',
      platform: 'netlify',
      aiConfigured: Boolean(apiKey),
    }),
  };
}
