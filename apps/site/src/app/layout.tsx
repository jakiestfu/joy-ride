import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { siteDescription, siteUrl } from '../lib/site';
import './globals.css';

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: { default: 'Joy Ride | The page less traveled.', template: '%s · Joy Ride' },
  description: siteDescription,
  openGraph: {
    type: 'website',
    siteName: 'Joy Ride',
    title: 'Joy Ride | The page less traveled.',
    description: siteDescription,
  },
  twitter: { card: 'summary_large_image' },
  other: { 'color-scheme': 'light dark' },
};

export const viewport: Viewport = { themeColor: '#ffffff' };

const RootLayout = ({ children }: { children: ReactNode }) => (
  <html
    lang="en"
    className="overscroll-none scroll-auto scroll-pt-[90px] [--site-nav-height:76px] max-[760px]:[--site-nav-height:72px]"
  >
    <head>
      <link rel="help" href={`${siteUrl}llms.txt`} type="text/plain" title="Joy Ride agent guide" />
    </head>
    <body className="m-0 min-w-80 bg-background font-sans text-foreground antialiased">
      {children}
    </body>
  </html>
);

export default RootLayout;
