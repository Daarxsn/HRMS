import { notFound } from 'next/navigation';
import LabClient from './LabClient';

/** Every shared part in every state, for whoever changes the design. It does not exist in production. */
export default function LabPage() {
  if (process.env.NODE_ENV === 'production') notFound();
  return <LabClient />;
}
