interface NetlifyEvent {
  httpMethod?: string;
}

export async function handler(_event: NetlifyEvent) {
  return {
    statusCode: 200,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      ok: true,
      service: 'hilaac-health-study-suite',
      platform: 'netlify',
      aiConfigured: Boolean(process.env.GEMINI_API_KEY),
    }),
  };
}
