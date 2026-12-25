// Hosts only. No YouTube/Google media hosts (googlevideo, ytimg, gstatic, googleapis, imasdk).
export const BLOCKED = new RegExp(
  '^https?://(?:[^/?#]*\\.)?(?:' +
    [
      'doubleclick.net',
      'googlesyndication.com',
      'googleadservices.com',
      'google-analytics.com',
      'googletagmanager.com',
      'googletagservices.com',
      'adnxs.com',
      'amazon-adsystem.com',
      'criteo.com',
      'criteo.net',
      'taboola.com',
      'outbrain.com',
      'scorecardresearch.com',
      'hotjar.com',
      'popads.net',
      'popcash.net',
      'propellerads.com',
      'exoclick.com',
      'juicyads.com',
      'adsterra.com',
    ]
      .join('|')
      .replaceAll('.', '\\.') +
    ')(?::\\d+)?(?:[/?#]|$)',
  'i',
)
