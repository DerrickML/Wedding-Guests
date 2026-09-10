import type { Metadata, Viewport } from 'next';
import { ReceptionProvider } from '@/components/reception-provider';
import { PwaRegistration } from '@/components/pwa';
import './globals.css';

export const metadata: Metadata = {
  title: { default: 'Ever After · Reception companion', template: '%s · Ever After' },
  description: 'A warm welcome for every guest. Your wedding guest lookup, seating, and check-in companion.',
  manifest: '/manifest.webmanifest',
  appleWebApp: { capable: true, statusBarStyle: 'default', title: 'Ever After' },
  icons: { icon: '/icon.svg', apple: '/icons/apple-touch-icon.png' },
  robots: { index: false, follow: false },
};
export const viewport: Viewport = { width: 'device-width', initialScale: 1, themeColor: '#254d3e' };
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return <html lang="en" data-scroll-behavior="smooth"><body><ReceptionProvider>{children}<PwaRegistration/></ReceptionProvider></body></html>;
}
