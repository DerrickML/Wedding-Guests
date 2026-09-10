import Link from 'next/link';
import { BrandMark } from '@/components/brand';
export default function NotFound() { return <main className="loading-screen"><BrandMark/><h1>This seat hasn’t been reserved.</h1><p>We couldn’t find that page. Let’s get you back to your guests.</p><Link className="button button-primary" href="/usher/search">Return to guest lookup</Link></main>; }
