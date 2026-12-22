/**
 * site-config.js
 * Settings you may want to change without touching the game code.
 * Leave a value empty ('') to hide that feature.
 */

const SiteConfig = {
    // The address people share. Change it when Wordulu gets its own domain.
    siteUrl: 'https://wordulu.netlify.app',

    // "ఇది నచ్చితే ఒక ఫిల్టర్ కాఫీ కానివ్వండి" on the result screen.
    // Shown when at least one of these is filled in.
    coffee: {
        upiId: '',        // e.g. 'yourname@okhdfcbank' (players in India pay by UPI)
        upiName: 'Wordulu',
        kofiUrl: ''       // e.g. 'https://ko-fi.com/wordulu' (cards / PayPal, for everyone else)
    },

    // "Follow on WhatsApp" link on the result screen and in settings.
    // e.g. 'https://whatsapp.com/channel/...'
    whatsappChannelUrl: ''
};
