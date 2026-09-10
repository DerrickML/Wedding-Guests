'use client';
export default function ErrorPage({ reset }: { reset: () => void }) { return <main className="loading-screen"><h1>Let’s try that again.</h1><p>Something interrupted the reception desk. Your saved check-ins are safe.</p><button className="button button-primary" onClick={reset}>Try again</button></main>; }
