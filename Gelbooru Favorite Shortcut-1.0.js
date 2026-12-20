// ==UserScript==
// @name         Gelbooru Favorite Shortcut
// @namespace    http://tampermonkey.net/
// @version      1.0
// @description  Favorite a Gelbooru post with F, or by hovering its link briefly
// @author       Acoolrocket, ChatGPT
// @match        https://gelbooru.com/*
// @grant        none
// @license MIT 
// ==/UserScript==

(function () {
    'use strict';

    const shortcutKey = 'f';
    const hoverDelay = 250;
    const favoriteEndpoint = '/public/addfav.php';

    let hoveredPost = null;
    let pendingHoverLink = null;
    let pendingHoverId = null;
    let hoverTimer = null;
    const favoritedPosts = new Set();
    const requestsInProgress = new Set();

    function postIdFromLink(link) {
        if (!link || !link.href) return null;
        let url;
        try {
            url = new URL(link.href, window.location.href);
        } catch (_) {
            return null;
        }
        if (url.hostname !== 'gelbooru.com' || url.pathname !== '/index.php') return null;
        if (url.searchParams.get('page') !== 'post' || url.searchParams.get('s') !== 'view') return null;
        const id = url.searchParams.get('id');
        return /^\d+$/.test(id || '') ? id : null;
    }

    function showFavoriteNotice(link) {
        const rect = link && link.getBoundingClientRect();
        if (!rect || !rect.width || !rect.height) return;

        const notice = document.createElement('div');
        notice.className = 'gelbooru-favorite-notice';
        notice.textContent = '💗';
        notice.style.left = `${rect.left + (rect.width / 2)}px`;
        notice.style.top = `${rect.top + (rect.height / 2)}px`;
        (document.body || document.documentElement).appendChild(notice);

        // Starting the animation on the next frame makes repeated notices reliable.
        window.requestAnimationFrame(() => notice.classList.add('is-visible'));
        window.setTimeout(() => notice.remove(), 1100);
    }

    function favoritePost(postId, link) {
        if (!postId || favoritedPosts.has(postId) || requestsInProgress.has(postId)) return;
        requestsInProgress.add(postId);
        // Gelbooru's own addFav flow votes first, then calls addfav.php.
        fetch(`/index.php?page=post&s=vote&id=${encodeURIComponent(postId)}&type=up`, { credentials: 'include' })
            .then(() => fetch(`${favoriteEndpoint}?id=${encodeURIComponent(postId)}`, { credentials: 'include', method: 'GET' }))
            .then(async (response) => {
                const result = (await response.text()).trim();
                if (!response.ok) throw new Error(`Favorite request failed (${response.status})`);
                if (result === '2') throw new Error('Gelbooru favorite failed: login required.');
                if (result === '3') throw new Error('Gelbooru favorite failed: post is already favorited.');
                favoritedPosts.add(postId);
            })
            .catch((error) => console.error('[Gelbooru Favorite Shortcut]', error))
            .finally(() => requestsInProgress.delete(postId));
    }

    function cancelHover() {
        if (hoverTimer !== null) {
            window.clearTimeout(hoverTimer);
            hoverTimer = null;
        }
        hoveredPost = null;
        pendingHoverLink = null;
        pendingHoverId = null;
    }

    function startHover(link) {
        const postId = postIdFromLink(link);
        if (!postId || hoveredPost?.link === link || pendingHoverLink === link) return;
        cancelHover();
        pendingHoverLink = link;
        pendingHoverId = postId;
        hoverTimer = window.setTimeout(() => {
            hoverTimer = null;
            if (pendingHoverLink === link && document.documentElement.contains(link)) {
                hoveredPost = { link, postId: pendingHoverId };
                pendingHoverLink = null;
                pendingHoverId = null;
            }
        }, hoverDelay);
    }

    // Delegation keeps this working with thumbnails appended by Pagetual.
    document.addEventListener('mouseover', (event) => {
        const link = event.target.closest && event.target.closest('a[href]');
        if (!link) return;
        if (event.relatedTarget && link.contains(event.relatedTarget)) return;
        startHover(link);
    });

    document.addEventListener('mouseout', (event) => {
        const link = event.target.closest && event.target.closest('a[href]');
        if (!link || (event.relatedTarget && link.contains(event.relatedTarget))) return;
        if (hoveredPost?.link === link || pendingHoverLink === link) cancelHover();
    });

    function currentPostNoticeTarget() {
        return document.querySelector('#image, #gelcomVideoPlayer') ||
            document.querySelector("a[onclick*='addFav']");
    }

    function addCurrentPostToFavorites() {
        const addToFavoritesButton = document.querySelector("a[onclick*='addFav']");
        if (!addToFavoritesButton) return false;
        showFavoriteNotice(currentPostNoticeTarget());
        addToFavoritesButton.click();
        return true;
    }

    document.addEventListener('keydown', (event) => {
        const activeElement = document.activeElement;
        const isEditable = activeElement && (/^(INPUT|TEXTAREA|SELECT)$/.test(activeElement.tagName) || activeElement.isContentEditable);
        if (event.key.toLowerCase() === shortcutKey && !isEditable) {
            if (hoveredPost) {
                event.preventDefault();
                showFavoriteNotice(hoveredPost.link);
                favoritePost(hoveredPost.postId, hoveredPost.link);
                return;
            }

            if (!document.querySelector("a[onclick*='addFav']")) return;
            event.preventDefault();
            addCurrentPostToFavorites();
        }
    });

    const style = document.createElement('style');
    style.textContent = `
        .gelbooru-favorite-notice {
            position: fixed; z-index: 2147483647; pointer-events: none;
            opacity: 0; transform: translate(-50%, -50%) scale(.55);
            font-size: 48px; line-height: 1;
            filter: drop-shadow(0 2px 3px rgba(0, 0, 0, .35));
        }
        .gelbooru-favorite-notice.is-visible {
            animation: gelbooru-favorite-pop 1s ease-out forwards;
        }
        @keyframes gelbooru-favorite-pop {
            0% { opacity: 0; transform: translate(-50%, -50%) scale(.55); }
            18% { opacity: 1; transform: translate(-50%, -50%) scale(1.15); }
            35% { opacity: 1; transform: translate(-50%, -50%) scale(1); }
            100% { opacity: 0; transform: translate(-50%, -50%) scale(1); }
        }
    `;
    (document.head || document.documentElement).appendChild(style);
})();
