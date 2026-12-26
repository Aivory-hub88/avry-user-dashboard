import styles from './AppIcon.module.css'

/** Software name to a logo file in /public/integrations. Names without a logo get a lettered tile. */
const LOGO: Record<string, string> = {
  'HubSpot CRM': 'hubspot',
  'Freshdesk': 'freshdesk',
  'Metabase (self-host)': 'metabase',
  'Notion': 'notion',
  'Cal.com (self-host)': 'cal',
  'Odoo': 'odoo',
  'ERPNext (self-host)': 'erpnext',
  'Microsoft Dynamics 365': 'microsoftDynamicsCrm',
  'Pipedrive': 'pipedrive',
  'Salesforce Sales Cloud': 'salesforce',
  'Shopify': 'shopify',
  'Onfleet': 'Onfleet',
  'Stripe': 'stripe',
  'Xero': 'xero',
  'Zoho Desk': 'zoho',
  'Zoho CRM': 'zoho',
  'Zoho Books': 'zoho',
  'Zoho Inventory': 'zoho',
  'Asana': 'asana',
  'Slack': 'slack',
  'Google Workspace': 'googleWorkspace',
  'Zendesk': 'zendesk',
  'Intercom': 'intercom',
  'Twilio (WhatsApp API)': 'twilio',
  'Mailchimp': 'mailchimp',
  'Airtable': 'airtable',
  'Google Looker Studio': 'lookerStudio',
  'Midtrans': 'midtrans',
  'Aivory Suite (Sheet, Paper, PDF)': 'icons/aivory-suite',
  'Aivory Mail': 'icons/aivory-mail',
  'Mekari Qontak': 'qontak',
  'Mekari Jurnal': 'mekariJurnal',
  'Mekari Talenta': 'mekariTalenta',
  'Scribe': 'scribe',
  'SAP Business One': 'sap',
  'Google Document AI': 'googleDocumentAi',
  'Moka POS': 'mokaPos',
  'Foodics': 'foodics',
  'Square POS': 'square',
  'Tap Payments': 'tapPayments',
  'DocuSign': 'docusign',
  'Qoyod': 'qoyod',
}

/** Logos that are already a complete app icon, so they fill the tile. */
const FILLS_TILE = new Set(['foodics', 'icons/aivory-suite', 'qontak', 'scribe'])

export function logoFileFor(name: string): string | null {
  return LOGO[name] ?? null
}

function hueOf(name: string): number {
  let h = 0
  for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) % 360
  return h
}

export default function AppIcon({ name, size = 44 }: { name: string; size?: number }) {
  const file = logoFileFor(name)
  const letter = (name.match(/[A-Za-z0-9]/)?.[0] ?? '?').toUpperCase()
  const hue = hueOf(name)
  const logoSize = file && FILLS_TILE.has(file) ? size : size * 0.58
  return (
    <span
      className={`${styles.tile} ${file ? styles.logoTile : styles.letterTile}`}
      style={{
        width: size,
        height: size,
        ...(file ? {} : { background: `linear-gradient(155deg, hsl(${hue} 70% 62%), hsl(${(hue + 40) % 360} 65% 42%))` }),
      }}
      aria-hidden="true"
    >
      {file ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={`/dashboard/integrations/${file}.svg`} alt="" width={logoSize} height={logoSize} className={styles.logo} loading="lazy" />
      ) : (
        <span className={styles.letter} style={{ fontSize: size * 0.44 }}>{letter}</span>
      )}
    </span>
  )
}
