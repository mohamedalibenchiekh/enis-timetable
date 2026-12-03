import { ChangelogPanel } from '@/components/ChangelogPanel';

export default function NouveautesPage() {
  return (
    <main style={{ padding: '24px', maxWidth: '800px', margin: '0 auto' }}>
      <div style={{ marginBottom: 20 }}>
        <a href="/" className="btn" style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
          ← Retour aux emplois du temps
        </a>
      </div>
      <h1 style={{ fontSize: '20px', marginBottom: '16px' }}>Nouveautés</h1>
      <ChangelogPanel />
    </main>
  );
}
