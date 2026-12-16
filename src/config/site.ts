const clientAreaUrl = import.meta.env.VITE_CLIENT_AREA_URL?.trim();

export const siteConfig = {
  name: 'Zapplink',
  description:
    'Free hosting for Node.js, Python, and Bun projects.',
  logo: '/logozapplink.png',
  links: {
    // Set VITE_CLIENT_AREA_URL when the live panel domain is ready.
    clientArea:
      clientAreaUrl || 'https://github.com/diaz1414/freehostingzapplinkV2',
    repository: 'https://github.com/diaz1414/freehostingzapplinkV2',
    developer: 'https://diaww.my.id',
  },
  runtimes: ['Node.js', 'Python', 'Bun'],
} as const;
