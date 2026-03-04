/**
 * Interface for all translatable strings in the Welcome Email.
 */
export interface WelcomeEmailI18n {
  preview: string;
  header: {
    badge: string;
  };
  hero: {
    congratulations: string;
    journeyTitle: string;
    description: string;
  };
  features: {
    label: string;
    lock: {
      title: string;
      descriptionPrefix: string;
      descriptionHighlight: string;
      descriptionSuffix: string;
    };
    ai: {
      title: string;
      descriptionPrefix: string;
      descriptionHighlight1: string;
      descriptionMiddle: string;
      descriptionHighlight2: string;
      descriptionSuffix: string;
    };
    deposits: {
      title: string;
      descriptionPrefix: string;
      descriptionHighlight1: string;
      descriptionMiddle: string;
      descriptionHighlight2: string;
      descriptionSuffix: string;
    };
    wealth: {
      title: string;
      description: string;
    };
  };
  cta: {
    button: string;
    note: string;
  };
  closing: {
    message: string;
    signature: string;
    team: string;
  };
  footer: {
    copyright: string;
    builtFor: string;
    website: string;
    linkedin: string;
  };
}

/**
 * Default English translations for the Welcome Email.
 */
export const defaultI18n: WelcomeEmailI18n = {
  preview: 'Welcome to Wealth — your future self will thank you.',
  header: {
    badge: 'WEALTH BY ENYTC',
  },
  hero: {
    congratulations: 'Congratulations',
    journeyTitle: "Let's go on a journey together.",
    description:
      "You've just made one of the most important decisions of your life. By joining Wealth, you're not just opening an account—you're choosing to protect your future self from emotional decisions and impulsive moves.",
  },
  features: {
    label: 'HOW IT WORKS (FOR SIMPLE PEOPLE)',
    lock: {
      title: 'Lock & Protect',
      descriptionPrefix: 'We help you',
      descriptionHighlight: 'lock your money for 5 or 10 years',
      descriptionSuffix: '. No panic selling, no impulsive decisions. Just steady, long-term growth.',
    },
    ai: {
      title: 'AI Managed',
      descriptionPrefix: 'Our AI handles all the complicated stuff. Whether you want',
      descriptionHighlight1: 'Safe & Steady',
      descriptionMiddle: 'stability or',
      descriptionHighlight2: 'Bold Growth',
      descriptionSuffix: "to build wealth, we've got you.",
    },
    deposits: {
      title: 'Monthly Deposits',
      descriptionPrefix: 'The real magic happens when you add consistently.',
      descriptionHighlight1: 'Small monthly deposits',
      descriptionMiddle: 'feed your locked vault and supercharge your',
      descriptionHighlight2: 'auto-compounding interest',
      descriptionSuffix: '.',
    },
    wealth: {
      title: 'Generational Wealth',
      description: 'This is how lives change. By being patient and consistent, you are building a legacy for yourself and your family.',
    },
  },
  cta: {
    button: 'Initialize Your First Vault',
    note: 'Start your journey with enterprise-grade security.',
  },
  closing: {
    message: "We're incredibly excited to have you on board. This is more than just an app; it's your partner in building the life you've always wanted. Let's make it happen.",
    signature: 'To your future,',
    team: 'The Wealth Team',
  },
  footer: {
    copyright: '© 2026 Enytc Corporation. All rights reserved.',
    builtFor: 'Built for scale, security, and longevity.',
    website: 'Website',
    linkedin: 'LinkedIn',
  },
};
