import React, { useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  MessageSquare,
  PhoneCall,
  Plus,
  Send,
  ShieldAlert,
  Star,
  Trash2,
  UserPlus,
  X,
} from 'lucide-react';
import {
  buildBroadcastWhatsAppUri,
  buildEmergencySosMessage,
  buildMultiSmsUri,
  buildSingleSmsUri,
  buildWhatsAppUri,
  getUniqueContactPhones,
  normalizeSmsPhone,
  triggerSmsUri,
} from '../lib/healthUtils';
import { resolveApiUrl } from '../lib/apiUrl';
import { BloodPressureLog, EmergencyContact, FIELD_LIMITS, HeartRateLog } from '../types/health';

interface EmergencyScreenProps {
  contacts: EmergencyContact[];
  userName?: string | null;
  latestHr?: HeartRateLog | null;
  latestBp?: BloodPressureLog | null;
  isEmbedded?: boolean;
  onSaveContact: (
    input: {
      name: string;
      relation: string;
      phone: string;
      isPrimary: boolean;
      notes?: string;
    },
    existingId?: string
  ) => Promise<void>;
  onDeleteContact: (id: string) => Promise<void>;
}

const RELATION_PRESETS = ['जीवनसाथी', 'बेटा / बेटी', 'माता / पिता', 'भाई / बहन', 'पारिवारिक डॉक्टर'];

export const EmergencyScreen: React.FC<EmergencyScreenProps> = ({
  contacts,
  userName,
  latestHr = null,
  latestBp = null,
  isEmbedded = false,
  onSaveContact,
  onDeleteContact,
}) => {
  const [showDialConfirm, setShowDialConfirm] = useState(false);
  const [sentNotice, setSentNotice] = useState<{ count: number; message: string } | null>(null);
  const [smsStatus, setSmsStatus] = useState<{
    kind: 'sending' | 'gateway_sent' | 'device_opened' | 'error';
    text: string;
  } | null>(null);
  const [copiedSms, setCopiedSms] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);

  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [name, setName] = useState('');
  const [relation, setRelation] = useState('बेटा / बेटी');
  const [phone, setPhone] = useState('');
  const [isPrimary, setIsPrimary] = useState(false);
  const [notes, setNotes] = useState('');
  const [formError, setFormError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const openAddForm = () => {
    setEditingId(undefined);
    setName('');
    setRelation('बेटा / बेटी');
    setPhone('');
    setIsPrimary(contacts.length === 0);
    setNotes('');
    setFormError(null);
    setFormOpen(true);
  };

  const openEditForm = (c: EmergencyContact) => {
    setEditingId(c.id);
    setName(c.name);
    setRelation(c.relation);
    setPhone(c.phone);
    setIsPrimary(c.isPrimary);
    setNotes(c.notes || '');
    setFormError(null);
    setFormOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);

    if (!name.trim()) {
      setFormError('कृपया संपर्क व्यक्ति का नाम लिखें।');
      return;
    }
    if (!relation.trim()) {
      setFormError('कृपया रिश्ता लिखें।');
      return;
    }
    if (!FIELD_LIMITS.PHONE_REGEX.test(phone.trim())) {
      setFormError('कृपया सही मोबाइल या फ़ोन नंबर दर्ज करें (6 से 20 अंक)।');
      return;
    }

    setSaving(true);
    try {
      await onSaveContact(
        {
          name: name.trim(),
          relation: relation.trim(),
          phone: phone.trim(),
          isPrimary,
          notes: notes.trim(),
        },
        editingId
      );
      setFormOpen(false);
      setEditingId(undefined);
    } catch {
      setFormError('संपर्क सहेजने में त्रुटि हुई। कृपया पुनः प्रयास करें।');
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteContact = async (id: string) => {
    setActionError(null);
    try {
      await onDeleteContact(id);
      setConfirmDeleteId(null);
    } catch {
      setActionError('संपर्क हटाने में समस्या आई। कृपया पुनः प्रयास करें।');
    }
  };

  const currentSosMessage = buildEmergencySosMessage({ userName, latestHr, latestBp });

  const dispatchServerSms = async (phones: string[], message: string, targetLabel: string) => {
    setSmsStatus({
      kind: 'sending',
      text: `${targetLabel} के लिए SMS भेजा जा रहा है...`,
    });

    try {
      const resp = await fetch(resolveApiUrl('/api/send-emergency-sms'), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ recipients: phones, message }),
      });

      const data = (await resp.json().catch(() => ({}))) as {
        configured?: boolean;
        sentCount?: number;
        total?: number;
        error?: string;
      };

      if (resp.ok && data.configured && (data.sentCount ?? 0) > 0) {
        setSmsStatus({
          kind: 'gateway_sent',
          text: `${targetLabel} (${phones.join(', ')}) पर SMS सफलतापूर्वक भेज दिया गया है।`,
        });
        return;
      }

      if (data.configured === false) {
        setSmsStatus({
          kind: 'device_opened',
          text: `${targetLabel} (${phones.join(', ')}) के लिए आपके डिवाइस का SMS ऐप नंबर और संदेश के साथ खोला गया है — कृपया SMS ऐप में Send दबाएँ। (कंप्यूटर से सीधे SMS भेजने के लिए SMS गेटवे सेट करें या फोन पर खोलें।)`,
        });
        return;
      }

      setSmsStatus({
        kind: 'error',
        text:
          data.error ||
          `${targetLabel} के लिए डिवाइस का SMS ऐप खोला गया है। यदि यह कंप्यूटर पर नहीं खुला, तो मोबाइल से भेजें या संदेश कॉपी करें।`,
      });
    } catch {
      setSmsStatus({
        kind: 'device_opened',
        text: `${targetLabel} (${phones.join(', ')}) के लिए आपके डिवाइस का SMS ऐप खोला गया है — कृपया SMS ऐप में Send दबाएँ।`,
      });
    }
  };

  const handleCopySmsMessage = async (message: string) => {
    try {
      if (navigator.clipboard?.writeText) {
        await navigator.clipboard.writeText(message);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = message;
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      setCopiedSms(true);
      setTimeout(() => setCopiedSms(false), 2500);
    } catch {
      setActionError('संदेश कॉपी नहीं हो सका।');
    }
  };

  const handleSendEmergencyMessage = () => {
    setActionError(null);
    const uniquePhones = getUniqueContactPhones(contacts);

    if (uniquePhones.length === 0) {
      openAddForm();
      setActionError('मदद संदेश भेजने के लिए कृपया पहले कम से कम एक आपातकालीन नंबर जोड़ें।');
      return;
    }

    const message = currentSosMessage;
    const smsUri = buildMultiSmsUri(contacts, message);

    if (smsUri) {
      triggerSmsUri(smsUri);
    }

    setSentNotice({
      count: uniquePhones.length,
      message,
    });
    void dispatchServerSms(uniquePhones, message, `सभी ${uniquePhones.length} नंबरों`);
  };

  const handleMultiSmsClick = (message: string) => {
    const uniquePhones = getUniqueContactPhones(contacts);
    if (uniquePhones.length === 0) {
      openAddForm();
      return;
    }
    void dispatchServerSms(uniquePhones, message, `सभी ${uniquePhones.length} नंबरों`);
  };

  const handleContactSmsClick = (contact: EmergencyContact, message: string) => {
    const normalizedPhone = normalizeSmsPhone(contact.phone);
    if (!normalizedPhone) {
      setActionError('इस संपर्क का मोबाइल नंबर मान्य नहीं है।');
      return;
    }
    setSentNotice({
      count: contacts.length || 1,
      message,
    });
    void dispatchServerSms([normalizedPhone], message, contact.name);
  };

  return (
    <div className="space-y-8">
      <section className="bg-white border border-[#E8E3DC] rounded-3xl p-6 sm:p-8 grid grid-cols-1 lg:grid-cols-12 gap-6 items-center">
        <div className="lg:col-span-7 space-y-3">
          <div className="inline-flex items-center gap-2 text-xs font-bold text-[#B91C1C]">
            <ShieldAlert className="w-4 h-4" />
            <span>भारत की राष्ट्रीय आपातकालीन सेवा</span>
          </div>
          {isEmbedded ? (
            <h2 className="text-2xl sm:text-3xl font-bold text-[#1C1917]">
              112 आपातकालीन सहायता केंद्र
            </h2>
          ) : (
            <h1 className="text-2xl sm:text-3xl font-bold text-[#1C1917]">
              112 आपातकालीन सहायता केंद्र
            </h1>
          )}
          <p className="text-sm sm:text-base text-[#57534E] leading-relaxed">
            यदि किसी भी समय अत्यधिक सीने में दर्द, चक्कर, साँस लेने में कठिनाई या कोई अन्य चिकित्सा
            आपातकाल महसूस हो, तो तुरंत <span className="font-bold text-[#1C1917]">112</span> या{' '}
            <span className="font-bold text-[#1C1917]">108 (एम्बुलेंस)</span> पर कॉल करें।
          </p>
        </div>

        <div className="lg:col-span-5 flex flex-col gap-3">
          {!showDialConfirm ? (
            <button
              type="button"
              onClick={() => setShowDialConfirm(true)}
              className="w-full min-h-[56px] px-6 py-4 rounded-2xl bg-[#DC2626] text-white font-bold text-lg hover:bg-[#B91C1C] active:scale-[0.98] transition-all flex items-center justify-center gap-3 shadow-sm"
            >
              <PhoneCall className="w-6 h-6" />
              <span>112 आपातकालीन मदद कॉल करें</span>
            </button>
          ) : (
            <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-2xl p-4 space-y-3">
              <p className="text-sm font-semibold text-[#991B1B]">
                क्या आप अभी भारत के आपातकालीन नंबर 112 पर कॉल करना चाहते हैं?
              </p>
              <div className="grid grid-cols-2 gap-2.5">
                <a
                  href="tel:112"
                  target="_top"
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#DC2626] text-white text-sm font-bold flex items-center justify-center gap-2 hover:bg-[#B91C1C]"
                >
                  <PhoneCall className="w-4 h-4" />
                  <span>हाँ, 112 कॉल करें</span>
                </a>
                <button
                  type="button"
                  onClick={() => setShowDialConfirm(false)}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-white border border-[#E8E3DC] text-[#1C1917] text-sm font-semibold hover:bg-[#F3EFEA]"
                >
                  वापस जाएं
                </button>
              </div>
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5">
            <a
              href="tel:108"
              target="_top"
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm font-semibold text-[#1C1917] hover:bg-[#F3EFEA] flex items-center justify-center gap-2"
            >
              <PhoneCall className="w-4 h-4 text-[#B91C1C]" />
              <span>108 एम्बुलेंस</span>
            </a>
            <button
              type="button"
              onClick={handleSendEmergencyMessage}
              className="min-h-[44px] px-4 py-2.5 rounded-xl bg-[#1C1917] text-white text-sm font-semibold hover:bg-[#292524] active:scale-[0.98] transition-all flex items-center justify-center gap-2"
            >
              <Send className="w-4 h-4" />
              <span>
                {contacts.length > 0
                  ? `मदद संदेश भेजें (${getUniqueContactPhones(contacts).length})`
                  : 'मदद संदेश भेजें'}
              </span>
            </button>
          </div>

          {sentNotice && contacts.length > 0 && (
            <div
              role="status"
              aria-live="polite"
              className="bg-[#F0FDFA] border border-[#99F6E4] rounded-2xl p-3.5 space-y-2.5"
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex items-start gap-2 text-xs text-[#0F766E]">
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                  <p className="font-semibold leading-relaxed">
                    {smsStatus
                      ? smsStatus.text
                      : `सभी ${sentNotice.count} आपातकालीन नंबरों पर मदद संदेश फ़ॉरवर्ड करने के लिए तैयार है।`}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="संदेश सूचना बंद करें"
                  onClick={() => {
                    setSentNotice(null);
                    setSmsStatus(null);
                  }}
                  className="text-[#57534E] hover:text-[#1C1917] p-0.5"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {buildMultiSmsUri(contacts, sentNotice.message) && (
                  <a
                    href={buildMultiSmsUri(contacts, sentNotice.message) ?? '#'}
                    target="_top"
                    onClick={() => handleMultiSmsClick(sentNotice.message)}
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#1C1917] text-white text-xs font-semibold hover:bg-[#292524] inline-flex items-center gap-1.5"
                  >
                    <MessageSquare className="w-3.5 h-3.5" />
                    <span>सभी पर SMS भेजें ({sentNotice.count})</span>
                  </a>
                )}
                {buildBroadcastWhatsAppUri(contacts, sentNotice.message) && (
                  <a
                    href={buildBroadcastWhatsAppUri(contacts, sentNotice.message) ?? '#'}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-[38px] px-3 py-1.5 rounded-xl bg-[#0F766E] text-white text-xs font-semibold hover:bg-[#115E59] inline-flex items-center gap-1.5"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>WhatsApp पर भेजें</span>
                  </a>
                )}
                <button
                  type="button"
                  onClick={() => void handleCopySmsMessage(sentNotice.message)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-white border border-[#99F6E4] text-[#0F766E] text-xs font-semibold hover:bg-[#CCFBF1]/40 inline-flex items-center gap-1.5"
                >
                  {copiedSms ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedSms ? 'कॉपी हुआ' : 'संदेश कॉपी करें'}</span>
                </button>
              </div>

              <div className="divide-y divide-[#CCFBF1] bg-white rounded-xl border border-[#CCFBF1] px-3 py-1">
                {contacts.map((c) => (
                  <div
                    key={c.id}
                    className="py-2 flex items-center justify-between gap-2 text-xs"
                  >
                    <div className="min-w-0">
                      <p className="font-semibold text-[#1C1917] truncate">{c.name}</p>
                      <p className="text-[#57534E] font-mono-num">{normalizeSmsPhone(c.phone)}</p>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <a
                        href={buildSingleSmsUri(c.phone, sentNotice.message)}
                        target="_top"
                        onClick={() => handleContactSmsClick(c, sentNotice.message)}
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#FAF9F7] border border-[#E8E3DC] font-semibold text-[#1C1917] hover:bg-[#F3EFEA] inline-flex items-center gap-1"
                      >
                        <MessageSquare className="w-3.5 h-3.5 text-[#B91C1C]" />
                        <span>SMS</span>
                      </a>
                      <a
                        href={buildWhatsAppUri(c.phone, sentNotice.message)}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="min-h-[34px] px-2.5 py-1 rounded-lg bg-[#F0FDFA] border border-[#99F6E4] font-semibold text-[#0F766E] hover:bg-[#CCFBF1]/50 inline-flex items-center gap-1"
                      >
                        <Send className="w-3.5 h-3.5" />
                        <span>WhatsApp</span>
                      </a>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </section>

      <section className="space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-xl font-bold text-[#1C1917]">परिवार के आपातकालीन संपर्क</h2>
            <p className="text-sm text-[#57534E]">
              आपात स्थिति में तुरंत कॉल करने या मदद संदेश भेजने के लिए अपने विश्वसनीय परिजनों के नंबर
              यहाँ सहेजें।
            </p>
          </div>

          <button
            type="button"
            onClick={openAddForm}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#1C1917] text-white text-sm font-semibold hover:bg-[#292524] transition-colors inline-flex items-center gap-2 self-start sm:self-auto whitespace-nowrap"
          >
            <UserPlus className="w-4 h-4" />
            <span>नया संपर्क जोड़ें</span>
          </button>
        </div>

        {actionError && (
          <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-2xl p-4 text-sm text-[#B91C1C]">
            {actionError}
          </div>
        )}

        {formOpen && (
          <form
            onSubmit={handleSave}
            className="bg-white border border-[#E8E3DC] rounded-3xl p-6 space-y-5"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-base font-bold text-[#1C1917]">
                {editingId ? 'संपर्क विवरण बदलें' : 'नया पारिवारिक संपर्क जोड़ें'}
              </h3>
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="text-sm font-medium text-[#57534E] hover:text-[#1C1917] min-h-[40px] px-2"
              >
                बंद करें
              </button>
            </div>

            {formError && (
              <div className="bg-[#FEF2F2] border border-[#FECACA] rounded-xl p-3 text-sm text-[#B91C1C]">
                {formError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label htmlFor="contact-name" className="block text-sm font-semibold text-[#1C1917]">
                  पूरा नाम
                </label>
                <input
                  id="contact-name"
                  type="text"
                  maxLength={FIELD_LIMITS.CONTACT_NAME_MAX}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="उदा. राजेश शर्मा"
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm text-[#1C1917] focus:outline-none focus:border-[#1C1917]"
                />
              </div>

              <div className="space-y-1.5">
                <label htmlFor="contact-phone" className="block text-sm font-semibold text-[#1C1917]">
                  मोबाइल नंबर
                </label>
                <input
                  id="contact-phone"
                  type="tel"
                  maxLength={FIELD_LIMITS.CONTACT_PHONE_MAX}
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="उदा. +91 98765 43210"
                  required
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm font-mono-num text-[#1C1917] focus:outline-none focus:border-[#1C1917]"
                />
              </div>
            </div>

            <div className="space-y-2">
              <label htmlFor="contact-relation" className="block text-sm font-semibold text-[#1C1917]">
                रिश्ता
              </label>
              <div className="flex flex-wrap gap-2 mb-2">
                {RELATION_PRESETS.map((preset) => (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => setRelation(preset)}
                    className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-medium border transition-colors ${
                      relation === preset
                        ? 'bg-[#1C1917] text-white border-[#1C1917]'
                        : 'bg-[#FAF9F7] text-[#57534E] border-[#E8E3DC] hover:text-[#1C1917]'
                    }`}
                  >
                    {preset}
                  </button>
                ))}
              </div>
              <input
                id="contact-relation"
                type="text"
                maxLength={FIELD_LIMITS.CONTACT_RELATION_MAX}
                value={relation}
                onChange={(e) => setRelation(e.target.value)}
                required
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm text-[#1C1917] focus:outline-none focus:border-[#1C1917]"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 items-center">
              <div className="space-y-1.5">
                <label htmlFor="contact-notes" className="block text-sm font-semibold text-[#1C1917]">
                  टिप्पणी (वैकल्पिक)
                </label>
                <input
                  id="contact-notes"
                  type="text"
                  maxLength={FIELD_LIMITS.CONTACT_NOTES_MAX}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="उदा. पास ही रहते हैं / शहर"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-[#FAF9F7] border border-[#E8E3DC] text-sm text-[#1C1917] focus:outline-none focus:border-[#1C1917]"
                />
              </div>

              <label className="flex items-center gap-3 pt-4 sm:pt-6 cursor-pointer min-h-[44px]">
                <input
                  type="checkbox"
                  checked={isPrimary}
                  onChange={(e) => setIsPrimary(e.target.checked)}
                  className="w-5 h-5 accent-[#B91C1C] rounded"
                />
                <span className="text-sm font-medium text-[#1C1917]">
                  इसे मुख्य (Primary) आपातकालीन संपर्क बनाएं
                </span>
              </label>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2">
              <button
                type="button"
                onClick={() => setFormOpen(false)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-[#F3EFEA] text-sm font-semibold text-[#1C1917]"
              >
                रद्द करें
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-6 py-2 rounded-xl bg-[#B91C1C] text-white text-sm font-bold hover:bg-[#991B1B] disabled:opacity-60"
              >
                {saving ? 'सहेजा जा रहा है...' : 'संपर्क सहेजें'}
              </button>
            </div>
          </form>
        )}

        {contacts.length === 0 ? (
          <div className="bg-white border border-[#E8E3DC] rounded-3xl p-8 text-center space-y-3">
            <p className="text-base font-semibold text-[#1C1917]">
              अभी कोई पारिवारिक संपर्क सहेजा नहीं गया है
            </p>
            <p className="text-sm text-[#57534E] max-w-md mx-auto">
              अपने घर के किसी सदस्य या भरोसेमंद व्यक्ति का नंबर जोड़ें ताकि ज़रूरत पड़ने पर होम
              स्क्रीन से सीधे कॉल कर सकें।
            </p>
            <button
              type="button"
              onClick={openAddForm}
              className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#B91C1C] text-white text-sm font-semibold hover:bg-[#991B1B] inline-flex items-center gap-2"
            >
              <Plus className="w-4 h-4" />
              <span>पहला संपर्क जोड़ें</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {contacts.map((contact) => {
              const isConfirming = confirmDeleteId === contact.id;
              return (
                <div
                  key={contact.id}
                  className="bg-white border border-[#E8E3DC] rounded-3xl p-5 flex flex-col justify-between gap-4"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-base font-bold text-[#1C1917] truncate">
                          {contact.name}
                        </h3>
                        {contact.isPrimary && (
                          <Star
                            className="w-4 h-4 text-[#B91C1C] fill-[#B91C1C] shrink-0"
                            aria-label="मुख्य संपर्क"
                          />
                        )}
                      </div>
                      <p className="text-xs text-[#78716C]">
                        {contact.relation}
                        {contact.isPrimary ? ' · मुख्य संपर्क' : ''}
                      </p>
                      <p className="text-base font-semibold text-[#1C1917] font-mono-num pt-1">
                        {contact.phone}
                      </p>
                      {contact.notes && <p className="text-xs text-[#57534E]">{contact.notes}</p>}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {isConfirming ? (
                        <>
                          <button
                            type="button"
                            onClick={() => handleDeleteContact(contact.id)}
                            className="min-h-[38px] px-2.5 py-1 rounded-lg bg-[#DC2626] text-white text-xs font-semibold"
                          >
                            हटाएं
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[38px] px-2.5 py-1 rounded-lg bg-[#F3EFEA] text-[#1C1917] text-xs font-semibold"
                          >
                            रद्द
                          </button>
                        </>
                      ) : (
                        <>
                          <button
                            type="button"
                            aria-label="संपर्क संपादित करें"
                            onClick={() => openEditForm(contact)}
                            className="min-h-[44px] min-w-[44px] rounded-xl text-[#57534E] hover:text-[#1C1917] hover:bg-[#F3EFEA] flex items-center justify-center"
                          >
                            <Edit3 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            aria-label="संपर्क हटाएं"
                            onClick={() => setConfirmDeleteId(contact.id)}
                            className="min-h-[44px] min-w-[44px] rounded-xl text-[#78716C] hover:text-[#DC2626] hover:bg-[#FEF2F2] flex items-center justify-center"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <a
                      href={`tel:${contact.phone.replace(/\s+/g, '')}`}
                      target="_top"
                      className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#F3EFEA] text-[#1C1917] text-sm font-semibold hover:bg-[#E8E3DC] transition-colors flex items-center justify-center gap-2"
                    >
                      <PhoneCall className="w-4 h-4 text-[#B91C1C] shrink-0" />
                      <span className="truncate">कॉल करें</span>
                    </a>
                    <a
                      href={buildSingleSmsUri(contact.phone, currentSosMessage)}
                      target="_top"
                      onClick={() => handleContactSmsClick(contact, currentSosMessage)}
                      className="min-h-[44px] px-3 py-2.5 rounded-xl bg-[#1C1917] text-white text-sm font-semibold hover:bg-[#292524] transition-colors flex items-center justify-center gap-2"
                    >
                      <MessageSquare className="w-4 h-4 shrink-0" />
                      <span className="truncate">SMS भेजें</span>
                    </a>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <section className="bg-white border border-[#E8E3DC] rounded-3xl p-6 space-y-3">
        <h2 className="text-base font-bold text-[#1C1917]">आपातकालीन तैयारी के सरल नियम</h2>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm text-[#57534E]">
          <div className="bg-[#FAF9F7] rounded-2xl p-4">
            <p className="font-semibold text-[#1C1917]">1. शांत रहें और बैठें</p>
            <p className="text-xs mt-1 leading-relaxed">
              अचानक असहज महसूस होने पर तुरंत आरामदायक स्थिति में बैठें या लेटें और किसी नजदीकी
              व्यक्ति को पास बुलाएं।
            </p>
          </div>
          <div className="bg-[#FAF9F7] rounded-2xl p-4">
            <p className="font-semibold text-[#1C1917]">2. तुरंत 112 पर कॉल करें</p>
            <p className="text-xs mt-1 leading-relaxed">
              गंभीर लक्षण होने पर देरी न करें। भारत में 112 पर कॉल करने से पुलिस, एम्बुलेंस और
              अन्य आपातकालीन मदद मिलती है।
            </p>
          </div>
          <div className="bg-[#FAF9F7] rounded-2xl p-4">
            <p className="font-semibold text-[#1C1917]">3. अपनी रिपोर्ट पास रखें</p>
            <p className="text-xs mt-1 leading-relaxed">
              ऐप के इतिहास अनुभाग से अपनी पिछली BP और धड़कन की जानकारी डॉक्टर को दिखाने के लिए
              डाउनलोड करके रखें।
            </p>
          </div>
        </div>
      </section>
    </div>
  );
};
