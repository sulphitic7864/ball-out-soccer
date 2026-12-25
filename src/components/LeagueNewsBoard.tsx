import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ImagePlus, MessageSquare, Newspaper, Plus, Send, Vote, X } from 'lucide-react';
import type { HostSport, LeagueDatabase, LeagueNewsPost } from '../types.ts';
import { useAppAuth } from '../auth/AuthProvider.tsx';
import { notifyToastFromMessage } from '../utils/toastNotifications.ts';

interface LeagueNewsBoardProps {
  db: LeagueDatabase;
  leagueId: string;
  isGlobalBoard?: boolean;
  activePlayerId: string;
  onDatabaseUpdate: (db: LeagueDatabase) => void;
}

const COMMUNITY_REACTIONS = ['👍', '👎', '🔥', '😂', '⚽'] as const;
const DEFAULT_POLL_OPTIONS = ['Yes', 'No', 'Not sure'];

export const LeagueNewsBoard: React.FC<LeagueNewsBoardProps> = ({
  db,
  leagueId,
  isGlobalBoard = false,
  activePlayerId,
  onDatabaseUpdate,
}) => {
  const auth = useAppAuth();
  const [kind, setKind] = useState<'message' | 'poll'>('message');
  const [globalSport, setGlobalSport] = useState<HostSport>('soccer');
  const [text, setText] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const imageInputRef = useRef<HTMLInputElement>(null);
  const [pollOptions, setPollOptions] = useState(DEFAULT_POLL_OPTIONS);
  const [comments, setComments] = useState<Record<string, string>>({});
  const [replyingToPostId, setReplyingToPostId] = useState('');
  const setFeedback = (message: string) => notifyToastFromMessage(message);
  const league = db.leagues.find((entry) => entry.id === leagueId);
  const globalBoard = isGlobalBoard || !league;
  const pollsEnabled = globalBoard
    ? db.leagues.some((entry) => entry.status === 'LIVE')
    : league?.status === 'LIVE';
  const player = db.players.find((entry) => entry.id === activePlayerId && entry.leagueId === leagueId);
  const canParticipate = auth.isSignedIn && auth.emailVerified;
  const canCreatePost =
    canParticipate && (db.communityPostingMode !== 'admin-only' || auth.isAdmin);
  const participantName = player?.name || displayName.trim();
  const isGlobalPost = (post: LeagueNewsPost) =>
    Boolean(post.isGlobal) || !db.leagues.some((entry) => entry.id === post.leagueId);
  const posts = useMemo(
    () =>
      (db.newsPosts || [])
        .filter((post) =>
          (post.kind !== 'poll' || pollsEnabled) &&
          (globalBoard
            ? isGlobalPost(post)
            : !isGlobalPost(post) &&
              post.leagueId === leagueId &&
              post.week === (league?.currentWeek ?? 1))
        )
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt)),
    [db.newsPosts, db.leagues, globalBoard, leagueId, league?.currentWeek, pollsEnabled]
  );
  const archivedCount = (db.newsPosts || []).filter(
    (post) =>
      !isGlobalPost(post) &&
      post.leagueId === leagueId &&
      post.week !== (league?.currentWeek ?? 1)
  ).length;

  useEffect(() => {
    if (!pollsEnabled && kind === 'poll') setKind('message');
  }, [pollsEnabled, kind]);

  useEffect(() => {
    if (!imageFile) {
      setImagePreview('');
      return;
    }
    const previewUrl = URL.createObjectURL(imageFile);
    setImagePreview(previewUrl);
    return () => URL.revokeObjectURL(previewUrl);
  }, [imageFile]);

  const update = async (url: string, body: object): Promise<boolean> => {
    try {
      const token = await auth.getToken();
      if (!token) {
        auth.openSignIn();
        throw new Error('Sign in with a verified account to continue.');
      }
      const response = await fetch(url, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify(body),
      });
      const data = (await response.json()) as LeagueDatabase & { error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not update league news.');
      onDatabaseUpdate(data);
      setFeedback('');
      return true;
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not update league news.');
      return false;
    }
  };

  const uploadCommunityImage = async (file: File): Promise<string> => {
    const token = await auth.getToken();
    if (!token) throw new Error('Sign in with a verified account to upload an image.');
    const response = await fetch('/api/community/images', {
      method: 'POST',
      headers: {
        'Content-Type': file.type,
        Authorization: `Bearer ${token}`,
      },
      body: file,
    });
    const data = (await response.json()) as { imageUrl?: string; error?: string };
    if (!response.ok || !data.imageUrl) {
      throw new Error(data.error || 'Could not upload the community image.');
    }
    return data.imageUrl;
  };

  const createPost = async (event: React.FormEvent) => {
    event.preventDefault();
    if (isSubmitting) return;
    if (!canParticipate) {
      auth.openSignIn();
      return;
    }
    if (!participantName) {
      setFeedback('Enter the name you want to use in the community.');
      return;
    }
    if (kind === 'poll' && !pollsEnabled) {
      setFeedback('Polls are available only while an event is live.');
      return;
    }
    if (kind === 'poll' && !text.trim()) {
      setFeedback('Add a question before publishing the poll.');
      return;
    }
    if (!text.trim() && !imageFile) {
      setFeedback('Write a post or attach an image.');
      return;
    }
    const options = pollOptions.map((option) => option.trim()).filter(Boolean);
    if (kind === 'poll' && options.length < 2) {
      setFeedback('Add at least two poll responses before publishing.');
      return;
    }
    setIsSubmitting(true);
    try {
      let imageUrl: string | undefined;
      if (imageFile) {
        imageUrl = await uploadCommunityImage(imageFile);
      }
      const saved = await update(globalBoard ? '/api/community/news' : `/api/leagues/${leagueId}/news`, {
        authorName: participantName,
        kind,
        text,
        sport: globalBoard ? globalSport : undefined,
        imageUrl,
        options: kind === 'poll' ? options : undefined,
      });
      if (saved) {
        setText('');
        setImageFile(null);
        if (imageInputRef.current) imageInputRef.current.value = '';
        if (kind === 'poll') setPollOptions(DEFAULT_POLL_OPTIONS);
      }
    } catch (error) {
      setFeedback(error instanceof Error ? error.message : 'Could not upload the community image.');
    } finally {
      setIsSubmitting(false);
    }
  };

  if (!league && !globalBoard) {
    return (
      <div className="rounded-2xl border border-white/10 bg-[#111821] p-6 text-sm text-slate-400">
        Select a league to browse its community.
      </div>
    );
  }

  return (
    <div className="space-y-5">
      <div className="rounded-2xl border border-white/10 bg-[#111821] p-5 sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2">
            <Newspaper className="h-5 w-5 text-emerald-400" />
            <div>
              <h2 className="font-display text-xl font-bold text-white">
                {globalBoard ? 'Ball Out Community' : `${league?.name} News & Community`}
              </h2>
              <p className="text-xs text-slate-400">
                {globalBoard
                  ? 'A shared space for Soccer, Basketball, and Volleyball players. Polls are available while an event is live.'
                  : 'Share posts with this league only. Polls are available while an event is live; no paid registration is required.'}
              </p>
            </div>
          </div>
          {!globalBoard && league && (
            <span className="rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              Week {league.currentWeek}
            </span>
          )}
        </div>

        {!canParticipate && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs text-amber-200">
            <span>
              {db.communityPostingMode === 'admin-only'
                ? 'Community is open to browse. Sign in for free to reply, react, and vote; only administrators can publish new posts.'
                : 'Community is open to everyone. Sign in for free to post, share pictures, reply, react, and vote; no team or paid registration is required.'}
            </span>
            <button type="button" onClick={auth.openSignIn} className="rounded-lg border border-amber-300/30 px-3 py-1.5 font-semibold text-amber-100 hover:bg-amber-400/10">
              Sign in to participate
            </button>
          </div>
        )}
        {canParticipate && !canCreatePost && (
          <div className="mt-4 rounded-lg border border-amber-400/20 bg-amber-400/5 px-3 py-2 text-xs text-amber-200">
            Only administrators can publish Community posts right now.
          </div>
        )}
        {canCreatePost && <form onSubmit={createPost} className="mt-4 space-y-3 rounded-xl border border-white/10 bg-[#090D12] p-3">
          {!player && (
            <input
              required
              maxLength={60}
              value={displayName}
              onChange={(event) => setDisplayName(event.target.value)}
              placeholder="Name to show in the community"
              className="w-full rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
            />
          )}
          <div className="flex gap-2">
            {(['message', 'poll'] as const)
              .filter((nextKind) => nextKind === 'message' || pollsEnabled)
              .map((nextKind) => (
              <button
                key={nextKind}
                type="button"
                onClick={() => setKind(nextKind)}
                className={`rounded-lg px-3 py-1.5 text-xs font-semibold capitalize cursor-pointer ${
                  kind === nextKind ? 'bg-emerald-500 text-slate-950' : 'border border-white/10 text-slate-300'
                }`}
              >
                {nextKind === 'poll' ? 'Post a poll' : 'Write a post'}
              </button>
              ))}
          </div>
          {globalBoard && (
            <label className="block text-xs font-semibold text-slate-300">
              Sport tag
              <select
                value={globalSport}
                onChange={(event) => setGlobalSport(event.target.value as HostSport)}
                className="mt-1 block min-h-10 w-full rounded-lg border border-white/15 bg-[#111821] px-3 text-sm text-white"
              >
                <option value="soccer">Soccer</option>
                <option value="basketball">Basketball</option>
                <option value="volleyball">Volleyball</option>
              </select>
            </label>
          )}
          <textarea
            required={kind === 'poll' || !imageFile}
            maxLength={1000}
            value={text}
            onChange={(event) => setText(event.target.value)}
            placeholder={
              kind === 'poll'
                ? globalBoard ? 'Ask the community a question…' : 'Ask your division a question…'
                : globalBoard ? 'Share something with the multi-sport community…' : 'Share league news, a shout-out, or a matchday update…'
            }
            className="min-h-20 w-full rounded-lg border border-white/15 bg-[#111821] p-3 text-sm text-white"
          />
          <div className="flex flex-wrap items-center gap-3">
            <label
              htmlFor={`community-image-${leagueId || 'global'}`}
              className="inline-flex cursor-pointer items-center gap-2 rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-300 hover:border-emerald-400/40 hover:text-white"
            >
              <ImagePlus className="h-4 w-4" />
              Add a picture
            </label>
            <input
              id={`community-image-${leagueId || 'global'}`}
              ref={imageInputRef}
              type="file"
              accept="image/jpeg,image/png,image/webp,image/gif,image/avif,image/bmp"
              className="sr-only"
              disabled={isSubmitting}
              onChange={(event) => {
                const file = event.target.files?.[0] || null;
                if (!file) return;
                if (!['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif', 'image/bmp'].includes(file.type)) {
                  setFeedback('Choose a JPEG, PNG, WebP, GIF, AVIF, or BMP image.');
                  event.target.value = '';
                  return;
                }
                if (file.size > 5 * 1024 * 1024) {
                  setFeedback('Community images must be 5 MB or smaller.');
                  event.target.value = '';
                  return;
                }
                setFeedback('');
                setImageFile(file);
              }}
            />
            {imageFile && (
              <button
                type="button"
                onClick={() => {
                  setImageFile(null);
                  if (imageInputRef.current) imageInputRef.current.value = '';
                }}
                disabled={isSubmitting}
                className="inline-flex items-center gap-1 text-xs text-slate-400 hover:text-white"
              >
                <X className="h-3.5 w-3.5" />
                Remove picture
              </button>
            )}
          </div>
          {imageFile && imagePreview && (
            <div className="flex items-start gap-3 rounded-lg border border-white/10 bg-[#111821] p-2">
              <img src={imagePreview} alt="Community post preview" className="h-20 w-20 rounded-md object-cover" />
              <span className="pt-1 text-xs text-slate-400">{imageFile.name}</span>
            </div>
          )}
          {kind === 'poll' && (
            <fieldset className="space-y-2">
              <legend className="text-xs font-semibold text-slate-300">Poll responses</legend>
              {pollOptions.map((option, index) => (
                <div key={index} className="flex gap-2">
                  <input
                    aria-label={`Poll response ${index + 1}`}
                    maxLength={100}
                    value={option}
                    onChange={(event) =>
                      setPollOptions((current) =>
                        current.map((response, responseIndex) =>
                          responseIndex === index ? event.target.value : response
                        )
                      )
                    }
                    placeholder={`Response ${index + 1}`}
                    className="min-w-0 flex-1 rounded-lg border border-white/15 bg-[#111821] px-3 py-2 text-xs text-white"
                  />
                  {pollOptions.length > 2 && (
                    <button
                      type="button"
                      aria-label={`Remove response ${index + 1}`}
                      onClick={() =>
                        setPollOptions((current) => current.filter((_, responseIndex) => responseIndex !== index))
                      }
                      className="rounded-lg border border-white/10 px-2 text-slate-300 hover:text-white cursor-pointer"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  )}
                </div>
              ))}
              <button
                type="button"
                onClick={() => setPollOptions((current) => [...current, ''])}
                className="inline-flex items-center gap-1 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:text-white cursor-pointer"
              >
                <Plus className="h-3.5 w-3.5" />
                Add response
              </button>
            </fieldset>
          )}
          <button type="submit" disabled={isSubmitting} className="inline-flex items-center gap-2 rounded-lg bg-emerald-500 px-4 py-2 text-xs font-bold text-slate-950 cursor-pointer disabled:cursor-not-allowed disabled:opacity-50">
            {isSubmitting ? null : kind === 'poll' ? <Vote className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
            {isSubmitting ? 'Publishing…' : `Publish ${kind === 'poll' ? 'Poll' : 'Post'}`}
          </button>
        </form>}
      </div>

      {posts.length === 0 ? (
        <div className="rounded-2xl border border-white/10 bg-[#111821] p-8 text-center text-sm text-slate-400">
          {globalBoard ? 'No community posts yet. Start the conversation.' : 'No posts this game week yet. Start the division conversation.'}
        </div>
      ) : (
        <div className="space-y-4">
          {posts.map((post: LeagueNewsPost) => {
            const isCommunityPoll = post.kind === 'poll' && isGlobalPost(post);
            return (
              <article key={post.id} className="rounded-2xl border border-white/10 bg-[#111821] p-5 space-y-4">
                <header className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-white">
                      {isCommunityPoll ? (
                        'Ball Out Community'
                      ) : (
                        <>
                          {post.authorName}{' '}
                          <span className="text-xs font-normal text-emerald-300">
                            · {isGlobalPost(post) ? 'Community' : post.teamName}
                          </span>
                        </>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500">
                      {isCommunityPoll ? '' : `${isGlobalPost(post) ? 'Community' : `Week ${post.week}`} · `}
                      {new Date(post.createdAt).toLocaleString()}
                    </div>
                    {isGlobalPost(post) && (
                      <span className="mt-1 inline-flex rounded-full border border-emerald-400/20 bg-emerald-400/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide text-emerald-300">
                        {post.sport || 'soccer'}
                      </span>
                    )}
                  </div>
                  {post.kind === 'poll' && (
                    <span className="rounded bg-amber-400/10 px-2 py-1 text-[10px] font-semibold text-amber-300">
                      {isCommunityPoll ? 'COMMUNITY POLL' : 'WEEKLY POLL'}
                    </span>
                  )}
                </header>
                {post.text && <p className="whitespace-pre-wrap text-sm text-slate-200">{post.text}</p>}
                {post.imageUrl && (
                  <img
                    src={post.imageUrl}
                    alt="Image shared in the community"
                    loading="lazy"
                    className="max-h-[28rem] w-full rounded-xl border border-white/10 object-contain"
                  />
                )}

                {post.kind === 'poll' && (
                  <div className="space-y-2">
                    {(post.options || []).map((option) => (
                      <button
                        key={option.id}
                        type="button"
                        disabled={!canParticipate}
                        onClick={() => void update(`/api/news/${post.id}/vote`, { optionId: option.id })}
                        className="flex w-full items-center justify-between rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-xs text-slate-200 hover:border-emerald-400/40 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        <span>{option.label}</span>
                        <span className="font-mono-num text-emerald-300">{option.voterIds.length}</span>
                      </button>
                    ))}
                  </div>
                )}

                <div className="flex flex-wrap gap-2">
                  {COMMUNITY_REACTIONS.map((emoji) => {
                    const reaction = post.reactions.find((entry) => entry.emoji === emoji);
                    return (
                      <button
                        key={emoji}
                        type="button"
                        disabled={!canParticipate}
                        onClick={() => void update(`/api/news/${post.id}/reaction`, { emoji })}
                        className="rounded-lg border border-white/10 bg-[#090D12] px-2.5 py-1.5 text-xs text-slate-200 disabled:cursor-not-allowed disabled:opacity-60"
                      >
                        {emoji} {reaction?.playerIds.length || 0}
                      </button>
                    );
                  })}
                </div>

                <div className="space-y-2 border-t border-white/10 pt-3">
                  {post.comments.map((comment) => (
                    <div key={comment.id} className="rounded-lg bg-[#090D12] px-3 py-2 text-xs">
                      <span className="font-semibold text-emerald-300">{comment.playerName}: </span>
                      <span className="text-slate-200">{comment.text}</span>
                    </div>
                  ))}
                  <button
                    type="button"
                    onClick={() => {
                      if (!canParticipate) {
                        auth.openSignIn();
                        return;
                      }
                      setReplyingToPostId((current) => current === post.id ? '' : post.id);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 px-3 py-1.5 text-xs font-semibold text-slate-300 hover:border-emerald-400/40 hover:text-white"
                  >
                    <MessageSquare className="h-3.5 w-3.5" />
                    Reply{post.comments.length > 0 ? ` (${post.comments.length})` : ''}
                  </button>
                  {canParticipate && replyingToPostId === post.id && <form
                    onSubmit={async (event) => {
                      event.preventDefault();
                      const comment = comments[post.id]?.trim();
                      if (!comment) return;
                      if (!participantName) {
                        setFeedback('Enter the name you want to use in the community.');
                        return;
                      }
                      const saved = await update(`/api/news/${post.id}/comment`, { authorName: participantName, text: comment });
                      if (saved) setComments((current) => ({ ...current, [post.id]: '' }));
                    }}
                    className="flex gap-2"
                  >
                    <MessageSquare className="mt-2 h-4 w-4 shrink-0 text-slate-500" />
                    {!player && (
                      <input
                        required
                        maxLength={60}
                        value={displayName}
                        onChange={(event) => setDisplayName(event.target.value)}
                        placeholder="Name"
                        aria-label="Name to show in the community"
                        className="w-28 shrink-0 rounded-lg border border-white/10 bg-[#090D12] px-2 py-2 text-xs text-white"
                      />
                    )}
                    <input
                      value={comments[post.id] || ''}
                      onChange={(event) => setComments((current) => ({ ...current, [post.id]: event.target.value }))}
                      maxLength={500}
                      placeholder={isGlobalPost(post) ? 'Reply to the community…' : 'Reply to the division…'}
                      className="min-w-0 flex-1 rounded-lg border border-white/10 bg-[#090D12] px-3 py-2 text-xs text-white"
                    />
                    <button type="submit" className="rounded-lg border border-white/10 px-3 py-2 text-xs font-semibold text-slate-200">Reply</button>
                  </form>}
                </div>
              </article>
            );
          })}
        </div>
      )}
      {archivedCount > 0 && (
        <p className="text-center text-[11px] text-slate-500">
          {archivedCount} previous-week post(s) retained in history
          {pollsEnabled ? '; weekly polls close when the next game week begins.' : '.'}
        </p>
      )}
    </div>
  );
};
