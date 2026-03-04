/**
 * Brand constants for consistency with wealth.enytc.com
 * Using hex codes and direct styles for cross-client compatibility.
 */

export const BRAND_COLORS = {
  bg: '#1a1d1c', // Match landing page brand-bg
  gold: '#f3c628', // Match landing page brand-gold
  amber: '#da7f53', // Match landing page brand-amber/coral
  teal: '#42a896', // Match landing page brand-teal
  white: '#ffffff',
  textSecondary: '#9ca3a0',
  textMuted: '#6b7572',
  cardBg: '#2a3531', // Subtle dark green from landing page
};

export const COMMON_STYLES = {
  main: {
    backgroundColor: BRAND_COLORS.bg,
    fontFamily: 'Inter, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif',
    color: BRAND_COLORS.white,
    margin: '0 auto',
  },
  container: {
    margin: '0 auto',
    padding: '40px 20px',
    width: '600px',
    maxWidth: '100%',
  },
  h1: {
    fontSize: '32px',
    fontWeight: '800',
    lineHeight: '1.2',
    margin: '0 0 20px',
    color: BRAND_COLORS.white,
    textAlign: 'center' as const,
  },
  text: {
    fontSize: '16px',
    lineHeight: '1.6',
    color: BRAND_COLORS.textSecondary,
    margin: '0 0 24px',
  },
  button: {
    backgroundColor: BRAND_COLORS.gold,
    borderRadius: '14px',
    color: BRAND_COLORS.bg,
    fontSize: '15px',
    fontWeight: '700',
    textDecoration: 'none',
    textAlign: 'center' as const,
    display: 'inline-block',
    padding: '16px 32px',
  },
  hr: {
    borderColor: 'rgba(255, 255, 255, 0.1)',
    margin: '40px 0 24px',
  },
};
