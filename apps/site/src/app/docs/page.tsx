import type { Metadata } from 'next';
import { DocsPage } from './_components/docs-content';
import { siteUrl } from '../../lib/site';
import '@joy-ride/ui/documentation.css';

export const metadata: Metadata = {
  title: 'Documentation',
  description:
    'Read the Joy Ride API documentation, from installation to authoring interactive page elements.',
  alternates: { canonical: `${siteUrl}docs/` },
};
const Page = () => <DocsPage />;
export default Page;
