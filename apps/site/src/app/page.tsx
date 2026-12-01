import type { Metadata } from 'next';
import { HomePage } from './_components/home-controller';

export const metadata: Metadata = { alternates: { canonical: '/' } };
const Page = () => <HomePage />;
export default Page;
