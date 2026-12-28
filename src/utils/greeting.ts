export interface ExecutiveGreeting {
  salutation: string;
  firstName: string;
  headline: string;
}

export function getExecutiveGreeting(date: Date = new Date(), fullName?: string | null): ExecutiveGreeting {
  const hour = date.getHours();
  const salutation =
    hour < 12 ? 'Good morning' : hour < 17 ? 'Good afternoon' : 'Good evening';
  const cleaned = (fullName || '').trim();
  const firstName = cleaned ? cleaned.split(/\s+/)[0] : '';
  const headline = firstName ? `${salutation}, ${firstName}` : salutation;
  return { salutation, firstName, headline };
}

export function formatExecutiveDate(date: Date = new Date()): string {
  return date.toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });
}
