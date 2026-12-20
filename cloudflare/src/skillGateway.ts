// A private service binding keeps the tunnel credentials and VPC permissions
// out of the application Worker and its regular deployment token.
export default {
  fetch(request, env) {
    if (request.method !== "POST" || new URL(request.url).pathname !== "/run")
      return new Response(null, { status: 404 });
    return env.RUNNER.fetch("http://runner.internal/hooks/run", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + env.JOB_KEY,
      },
      body: request.body,
      redirect: "manual",
      signal: request.signal,
    });
  },
} satisfies ExportedHandler<{ RUNNER: Fetcher; JOB_KEY: string }>;
