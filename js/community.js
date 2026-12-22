/**
 * community.js
 * The result screen's extras: share the grid (WhatsApp or the phone's share
 * sheet), "ఇది నచ్చితే ఒక ఫిల్టర్ కాఫీ కానివ్వండి", and the WhatsApp channel.
 * Links come from js/site-config.js; anything not set up stays hidden.
 */

const Community = (function() {
    const config = typeof SiteConfig !== 'undefined' ? SiteConfig : {};
    const coffee = config.coffee || {};

    function upiLink() {
        const params = new URLSearchParams({
            pa: coffee.upiId,
            pn: coffee.upiName || 'Wordulu',
            cu: 'INR',
            tn: 'Wordulu filter coffee'
        });
        return `upi://pay?${params.toString()}`;
    }

    function notify(message) {
        if (TeluguWordle.showNotification) TeluguWordle.showNotification(message);
    }

    async function shareOther() {
        const text = TeluguWordle.getShareText();
        WorduluStats.count(['shared']);
        if (navigator.share) {
            try {
                await navigator.share({ text });
                return;
            } catch (error) {
                if (error && error.name === 'AbortError') return; // they closed the sheet
            }
        }
        try {
            await navigator.clipboard.writeText(text);
            notify('కాపీ అయింది! (Copied, paste it anywhere)');
        } catch (error) {
            notify('కాపీ కాలేదు (Could not copy)');
        }
    }

    /** Called each time the result screen opens */
    function renderResult() {
        const text = TeluguWordle.getShareText();
        const whatsapp = document.getElementById('share-whatsapp');
        if (whatsapp) whatsapp.href = `https://wa.me/?text=${encodeURIComponent(text)}`;

        // Collapse the coffee options again
        const options = document.getElementById('coffee-options');
        const button = document.getElementById('coffee-button');
        if (options && button) {
            options.hidden = true;
            button.setAttribute('aria-expanded', 'false');
        }
    }

    function setupChannel(id) {
        const link = document.getElementById(id);
        if (!link || !config.whatsappChannelUrl) return;
        link.href = config.whatsappChannelUrl;
        link.hidden = false;
        link.addEventListener('click', () => WorduluStats.count(['channel']));
    }

    function setupCoffee() {
        const box = document.getElementById('coffee');
        if (!box || (!coffee.upiId && !coffee.kofiUrl)) return;
        box.hidden = false;

        const button = document.getElementById('coffee-button');
        const options = document.getElementById('coffee-options');
        button.addEventListener('click', () => {
            options.hidden = !options.hidden;
            button.setAttribute('aria-expanded', options.hidden ? 'false' : 'true');
            if (!options.hidden) WorduluStats.count(['coffee']);
        });

        if (coffee.upiId) {
            const upi = document.getElementById('coffee-upi');
            upi.href = upiLink();
            upi.hidden = false;
            // UPI links only open an app on phones, so show the ID as well
            const id = document.getElementById('coffee-upi-id');
            id.textContent = `UPI ID: ${coffee.upiId}`;
            id.hidden = false;
        }
        if (coffee.kofiUrl) {
            const kofi = document.getElementById('coffee-kofi');
            kofi.href = coffee.kofiUrl;
            kofi.hidden = false;
        }
    }

    function init() {
        const whatsapp = document.getElementById('share-whatsapp');
        if (whatsapp) whatsapp.addEventListener('click', () => WorduluStats.count(['shared']));
        const other = document.getElementById('share-other');
        if (other) other.addEventListener('click', shareOther);
        setupCoffee();
        setupChannel('channel-link');
        setupChannel('settings-channel-link');
    }

    document.addEventListener('DOMContentLoaded', init);

    return { renderResult };
})();
