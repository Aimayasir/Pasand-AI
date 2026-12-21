import React, { useState, useEffect } from 'react';
import { X, Download, Copy, Share2, MessageCircle, Trash2, Loader2 } from 'lucide-react';
import { apiRequest } from '../services/apiClient';
import { useToast } from '../context/ToastContext';
import { generateShareCardPng } from '../utils/shareCardCanvas';
import { isNativeApp, shareContent } from '../services/nativeService';

export function ShareCardModal({ open, onClose, category, title, item, facts = [] }) {
  const { success, error } = useToast();
  const [size, setSize] = useState('square');
  const [shareToken, setShareToken] = useState('');
  const [shareUrl, setShareUrl] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [pngBlob, setPngBlob] = useState(null);
  const [loading, setLoading] = useState(false);

  useEffect(() => {
    if (!open || !item) return;
    let cancelled = false;
    setLoading(true);
    apiRequest('/api/share', {
      method: 'POST',
      body: JSON.stringify({ category, title, item }),
    })
      .then((res) => {
        if (cancelled) return;
        const fullUrl = `${window.location.origin}${res.shareUrl}`;
        setShareToken(res.token);
        setShareUrl(fullUrl);
      })
      .catch((err) => {
        if (!cancelled) error(err.message || 'Could not create share link.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, category, title, item, error]);

  useEffect(() => {
    if (!open || !title) return;
    let revoked = false;
    generateShareCardPng({
      title,
      category,
      facts,
      imageUrl: item?.imageUrl || null,
      imageCredit: item?.imageCredit || null,
      imageLicense: item?.imageLicense || null,
      shareUrl: shareUrl || window.location.origin,
      size,
    }).then((blob) => {
      if (!blob || revoked) return;
      setPngBlob(blob);
      const url = URL.createObjectURL(blob);
      setPreviewUrl((old) => {
        if (old) URL.revokeObjectURL(old);
        return url;
      });
    });

    return () => {
      revoked = true;
    };
  }, [open, title, category, facts, item, shareUrl, size]);

  if (!open) return null;

  const handleDownload = () => {
    if (!previewUrl) return;
    const a = document.createElement('a');
    a.href = previewUrl;
    a.download = `pasand-ai-${category}-${size}.png`;
    a.click();
  };

  const handleNativeShare = async () => {
    if (isNativeApp()) {
      await shareContent({
        title: `${title} — Pasand AI`,
        text: `Check out "${title}" on Pasand AI!`,
        url: shareUrl || window.location.origin,
      });
      return;
    }
    if (!navigator.share || !pngBlob) return;
    try {
      const file = new File([pngBlob], `pasand-ai-${category}.png`, { type: 'image/png' });
      await navigator.share({
        title: `${title} — Pasand AI`,
        text: `Check out "${title}" on Pasand AI!`,
        url: shareUrl || window.location.origin,
        files: navigator.canShare?.({ files: [file] }) ? [file] : undefined,
      });
    } catch {
      // User cancelled share sheet
    }
  };

  const handleCopyLink = async () => {
    if (!shareUrl) return;
    await navigator.clipboard.writeText(shareUrl);
    success('Share link copied!');
  };

  const handleRevoke = async () => {
    if (!shareToken) return;
    try {
      await apiRequest(`/api/share/${encodeURIComponent(shareToken)}`, { method: 'DELETE' });
      success('Share link revoked.');
      onClose();
    } catch (err) {
      error(err.message || 'Could not revoke link.');
    }
  };

  const waHref = `https://wa.me/?text=${encodeURIComponent(
    `${title} — curated on Pasand AI (Aap ki pasand, AI ki samajh): ${shareUrl || window.location.origin}`
  )}`;

  return (
    <div className="fixed inset-0 z-50 bg-slate-950/70 backdrop-blur-xs flex items-center justify-center p-4">
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl max-w-lg w-full p-6 space-y-4 shadow-2xl max-h-[90vh] overflow-y-auto">
        <div className="flex items-center justify-between">
          <h3 className="font-bold text-base text-slate-900 dark:text-white">Share Card</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close share dialog"
            className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="flex gap-2">
          {[
            { id: 'square', label: 'Square (1080×1080)' },
            { id: 'story', label: 'Story (1080×1920)' },
          ].map((s) => (
            <button
              key={s.id}
              type="button"
              onClick={() => setSize(s.id)}
              className={`flex-1 py-2 px-3 rounded-xl text-xs font-semibold border transition-colors ${
                size === s.id
                  ? 'bg-primary border-primary text-white'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {s.label}
            </button>
          ))}
        </div>

        <div className="rounded-2xl overflow-hidden bg-slate-100 dark:bg-slate-800 flex items-center justify-center min-h-[240px]">
          {loading || !previewUrl ? (
            <Loader2 className="w-6 h-6 text-primary animate-spin" />
          ) : (
            <img
              src={previewUrl}
              alt={`${title} share card`}
              className="max-h-72 w-auto object-contain"
            />
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={handleNativeShare}
              className="col-span-2 py-2.5 px-4 rounded-xl bg-primary hover:bg-primary-dark text-white text-xs font-bold flex items-center justify-center gap-2"
            >
              <Share2 className="w-4 h-4" />
              Share Image
            </button>
          )}
          <button
            type="button"
            onClick={handleDownload}
            className="py-2.5 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Download className="w-4 h-4" />
            Download PNG
          </button>
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            className="py-2.5 px-3 rounded-xl bg-green-600 hover:bg-green-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <MessageCircle className="w-4 h-4" />
            WhatsApp
          </a>
          <button
            type="button"
            onClick={handleCopyLink}
            className="py-2 px-3 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Copy className="w-3.5 h-3.5" />
            Copy link
          </button>
          <button
            type="button"
            onClick={handleRevoke}
            className="py-2 px-3 rounded-xl border border-danger dark:border-danger text-danger hover:bg-danger/10 dark:hover:bg-danger/10 text-xs font-semibold flex items-center justify-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            Revoke link
          </button>
        </div>
      </div>
    </div>
  );
}
