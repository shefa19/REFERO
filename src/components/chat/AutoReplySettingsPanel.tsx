import React, { useState, useEffect, useMemo } from 'react';
import { Shop } from '../../types';
import { useAuth } from '../../context/AuthContext';
import { useStore } from '../../context/StoreContext';
import { useChat } from '../../context/ChatContext';
import { DEFAULT_AUTO_REPLY_MESSAGE } from '../../services/firebase/chatService';
import {
  Bot,
  Save,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
  Store,
  Info,
} from 'lucide-react';

interface AutoReplySettingsPanelProps {
  defaultShop: Shop;
}

export const AutoReplySettingsPanel: React.FC<AutoReplySettingsPanelProps> = ({
  defaultShop,
}) => {
  const { currentUser } = useAuth();
  const { shops, showToast } = useStore();
  const { saveAutoReplySettings } = useChat();

  const ownedShops = useMemo(() => {
    if (!currentUser) return [defaultShop];
    const matched = shops.filter(
      (s) => s.ownerId === currentUser.id || (currentUser.shopId && s.id === currentUser.shopId)
    );
    return matched.length > 0 ? matched : [defaultShop];
  }, [shops, currentUser, defaultShop]);

  const [selectedShopId, setSelectedShopId] = useState<string>(defaultShop.id);
  const activeShop = useMemo(
    () => ownedShops.find((s) => s.id === selectedShopId) || ownedShops[0] || defaultShop,
    [ownedShops, selectedShopId, defaultShop]
  );

  const [enabled, setEnabled] = useState<boolean>(activeShop.autoReplyEnabled !== false);
  const [message, setMessage] = useState<string>(
    activeShop.autoReplyMessage?.trim() || DEFAULT_AUTO_REPLY_MESSAGE
  );
  const [isSaving, setIsSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [savedSuccess, setSavedSuccess] = useState(false);

  useEffect(() => {
    setEnabled(activeShop.autoReplyEnabled !== false);
    setMessage(activeShop.autoReplyMessage?.trim() || DEFAULT_AUTO_REPLY_MESSAGE);
    setErrorMsg(null);
    setSavedSuccess(false);
  }, [activeShop.id, activeShop.autoReplyEnabled, activeShop.autoReplyMessage]);

  const handleRestoreDefault = () => {
    setMessage(DEFAULT_AUTO_REPLY_MESSAGE);
    setErrorMsg(null);
    setSavedSuccess(false);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    setSavedSuccess(false);

    const trimmed = message.trim();
    if (enabled && !trimmed) {
      setErrorMsg('Please enter an auto-reply message or turn automatic reply off.');
      return;
    }
    if (trimmed.length > 500) {
      setErrorMsg('Auto-reply message cannot exceed 500 characters.');
      return;
    }

    setIsSaving(true);
    const res = await saveAutoReplySettings(activeShop.id, enabled, trimmed);
    setIsSaving(false);

    if (res.success) {
      setSavedSuccess(true);
      showToast('Auto-reply settings saved!');
      setTimeout(() => setSavedSuccess(false), 4000);
    } else {
      setErrorMsg(res.error || 'Could not save auto-reply settings.');
    }
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleSave}
        className="lg:col-span-7 bg-white rounded-2xl border border-slate-200 p-5 sm:p-6 space-y-5 text-xs shadow-2xs"
      >
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pb-4 border-b border-slate-100">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#EAF3FF] text-[#142B4A] flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5 text-[#F47B44]" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-[#142B4A]">
                Offline Automatic Reply Settings
              </h3>
              <p className="text-slate-500 text-[11px] mt-0.5">
                Automatically respond to customer inquiries whenever you are offline.
              </p>
            </div>
          </div>

          {ownedShops.length > 1 && (
            <div className="flex items-center gap-2">
              <Store className="w-3.5 h-3.5 text-slate-400" />
              <select
                value={activeShop.id}
                onChange={(e) => setSelectedShopId(e.target.value)}
                className="px-2.5 py-1.5 bg-slate-50 border border-slate-200 rounded-lg font-semibold text-slate-700 focus:outline-hidden focus:border-[#142B4A]"
              >
                {ownedShops.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {/* Enable/Disable Toggle */}
        <div className="p-4 rounded-xl bg-slate-50 border border-slate-200 flex items-center justify-between gap-4">
          <div>
            <p className="font-bold text-slate-800 text-xs">
              Enable Automatic Reply When Offline
            </p>
            <p className="text-[11px] text-slate-500 mt-0.5">
              When active, customers messaging you while your account is offline receive your custom reply once every 5 minutes.
            </p>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={enabled}
            onClick={() => {
              setEnabled((prev) => !prev);
              setSavedSuccess(false);
            }}
            className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out ${
              enabled ? 'bg-emerald-600' : 'bg-slate-300'
            }`}
          >
            <span
              className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-xs transition duration-200 ease-in-out ${
                enabled ? 'translate-x-5' : 'translate-x-0'
              }`}
            />
          </button>
        </div>

        {/* Auto-reply Message Textarea */}
        <div className="space-y-2">
          <div className="flex items-center justify-between">
            <label className="font-bold text-slate-700">Automatic Reply Message</label>
            <span
              className={`font-mono text-[11px] ${
                message.length > 500 ? 'text-rose-600 font-bold' : 'text-slate-400'
              }`}
            >
              {message.length} / 500
            </span>
          </div>

          <textarea
            rows={4}
            maxLength={500}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              setErrorMsg(null);
              setSavedSuccess(false);
            }}
            placeholder="Write the automatic response customers see when you are offline..."
            className="w-full px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs text-slate-800 focus:outline-hidden focus:border-[#142B4A] leading-relaxed"
          />

          <div className="flex items-center justify-between gap-2 text-[11px] text-slate-500">
            <span className="flex items-center gap-1">
              <Info className="w-3.5 h-3.5 text-slate-400 shrink-0" />
              <span>Rule-based instant message (no extra fees or AI usage).</span>
            </span>
            <button
              type="button"
              onClick={handleRestoreDefault}
              className="inline-flex items-center gap-1 text-[#142B4A] hover:text-[#F47B44] font-semibold cursor-pointer"
            >
              <RotateCcw className="w-3 h-3" />
              <span>Restore Default</span>
            </button>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 bg-rose-50 border border-rose-200 text-rose-700 rounded-xl flex items-center gap-2 font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{errorMsg}</span>
          </div>
        )}

        {savedSuccess && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-emerald-800 rounded-xl flex items-center gap-2 font-medium">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>Auto-reply configuration saved to your storefront!</span>
          </div>
        )}

        <div className="flex items-center justify-end pt-2 border-t border-slate-100">
          <button
            type="submit"
            disabled={isSaving}
            className="px-5 py-2.5 bg-[#142B4A] hover:bg-[#1E3A5F] text-white font-bold rounded-xl transition-colors cursor-pointer flex items-center gap-2 shadow-xs disabled:opacity-50"
          >
            <Save className="w-4 h-4 text-[#F47B44]" />
            <span>{isSaving ? 'Saving Settings...' : 'Save Auto-Reply Settings'}</span>
          </button>
        </div>
      </form>

      {/* Live Customer Preview Card */}
      <div className="lg:col-span-5 bg-white rounded-2xl border border-slate-200 p-5 space-y-4 text-xs shadow-2xs">
        <div className="pb-3 border-b border-slate-100 flex items-center justify-between">
          <div>
            <h4 className="font-bold text-[#142B4A]">Customer Chat Preview</h4>
            <p className="text-[11px] text-slate-500">
              How customers see your automatic reply when you are offline
            </p>
          </div>
          <span
            className={`px-2 py-0.5 rounded text-[10px] font-bold uppercase ${
              enabled
                ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                : 'bg-slate-100 text-slate-500 border border-slate-200'
            }`}
          >
            {enabled ? 'Enabled' : 'Disabled'}
          </span>
        </div>

        <div className="bg-[#F7F8FA] rounded-xl p-4 border border-slate-200/80 space-y-3">
          {/* Simulated Customer Question */}
          <div className="flex justify-end">
            <div className="max-w-[82%] bg-[#142B4A] text-white rounded-2xl rounded-br-xs px-3.5 py-2 text-xs">
              Assalamu Alaikum! Is this product currently in fresh stock?
            </div>
          </div>

          {/* Simulated Auto-Reply */}
          {enabled ? (
            <div className="flex justify-start">
              <div className="max-w-[88%] bg-amber-50/90 border border-amber-200 rounded-2xl rounded-tl-xs px-3.5 py-2.5 space-y-1">
                <div className="flex items-center gap-1.5 text-[10px] font-bold text-amber-800 uppercase tracking-wider">
                  <Bot className="w-3.5 h-3.5 text-[#F47B44]" />
                  <span>Automatic Reply · Seller Offline</span>
                </div>
                <p className="text-xs text-slate-800 leading-relaxed whitespace-pre-wrap break-words">
                  {message.trim() || DEFAULT_AUTO_REPLY_MESSAGE}
                </p>
                <div className="text-[10px] text-amber-700/80 pt-0.5">{activeShop.name}</div>
              </div>
            </div>
          ) : (
            <div className="p-3 rounded-lg bg-slate-100 text-center text-[11px] text-slate-500 italic">
              Automatic offline reply is turned off. Customers will wait until you reply manually.
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
