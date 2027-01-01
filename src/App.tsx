import { useEffect, useMemo, useRef, useState } from 'react';
import { api, auth, notifications } from './platform';
import {
  BookOpen,
  Compass,
  Search,
  Library,
  UserRound,
  Crown,
  Bell,
  Sun,
  Moon,
  Plus,
  ArrowLeft,
  Heart,
  Users,
  ShieldCheck,
  Upload,
  LogIn,
  Download,
  Sparkles,
  Check,
  X,
  Menu,
  Volume2,
  Pause,
  Square,
  Clock3,
  RefreshCw,
} from 'lucide-react';

type User = { userId: string; email?: string; name?: string; picture?: string; role?: string };
type Profile = {
  userId: string;
  displayName: string;
  handle: string;
  followers: number;
  following: number;
  booksRead: number;
  chaptersRead: number;
  role: string;
  avatarUrl?: string;
  avatarFrame?: string;
  genderPreference?: string;
  genrePreferences?: string[];
};
type Rewards = { coins:number; votes:number; chapterVouchers:number; welcomeExpiresAt:string; dailyClaimAt?:string|null };
type Comic = { id: string; title: string; synopsis: string; authorId: string; authorName: string; status: string; createdAt: string; cover?: string; genre?: string; genres?: string[]; tags?: string[]; contentWarnings?: string[]; storyType?: 'comic' | 'novel'; panelCount?: number; chapterCount?: number; };
type WriterChapter = { title: string; content: string; authorThoughts?: string };
type StoryContent = { cover?: string; panels: { id: string; panelNumber: number; episodeNumber?: number; episodePanelNumber?: number; url: string; blob?: Blob }[]; chapters: { id: string; chapterNumber?: number; title: string; content: string; authorThoughts?: string; status?: string; scheduleAt?: string }[] };
type Page =
  | 'home'
  | 'explore'
  | 'search'
  | 'library'
  | 'profile'
  | 'writer'
  | 'writerManage'
  | 'writerChapter'
  | 'writerCreate'
  | 'privileges'
  | 'inbox'
  | 'achievements'
  | 'missions'
  | 'comic'
  | 'chapters'
  | 'reader'
  | 'bookmarks'
  | 'readingLists'
  | 'recommended'
  | 'creator'
  | 'admin'
  | 'appearance';

const OWNER_EMAIL = 'willoughbyadewalejudah@gmail.com';
const genres = [
  'Action',
  'Adventure',
  'Comedy',
  'Drama',
  'Fantasy',
  'Historical',
  'Horror',
  'Mystery',
  'Romance',
  'Science Fiction',
  'Slice of Life',
  'Supernatural',
  'Thriller',
  'Isekai',
  'School Life',
  'Others',
];
const genderOptions = ['Male', 'Female', 'Non-Binary', 'Other'];
const sample = [] as Comic[];
type OfflineStory = { comic: Comic; content: StoryContent; coverBlob?: Blob; savedAt: string };
async function fetchOfflineImage(url:string):Promise<Blob>{
  const response=await fetch(url,{mode:'cors',credentials:'omit'});
  if(!response.ok)throw new Error('An image could not be downloaded. Check your connection and try again.');
  const blob=await response.blob();
  if(!blob.type.startsWith('image/'))throw new Error('A downloaded file was not a valid image.');
  if(blob.size>20*1024*1024)throw new Error('An image is too large to save offline (maximum 20 MB per image).');
  return blob;
}
const OFFLINE_DB = 'phantom-novels-offline';
function openOfflineDb(): Promise<IDBDatabase> {
  return new Promise((resolve,reject)=>{ const request=indexedDB.open(OFFLINE_DB,1); request.onupgradeneeded=()=>{const db=request.result;if(!db.objectStoreNames.contains('stories'))db.createObjectStore('stories',{keyPath:'comic.id'});}; request.onsuccess=()=>resolve(request.result); request.onerror=()=>reject(request.error||new Error('Offline storage is unavailable.')); });
}
async function putOfflineStory(story:OfflineStory):Promise<void>{const db=await openOfflineDb();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('stories','readwrite');tx.objectStore('stories').put(story);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||new Error('Could not save this download.'));tx.onabort=()=>reject(tx.error||new Error('Download was interrupted.'));});db.close();}
async function getOfflineStory(id:string):Promise<OfflineStory|null>{const db=await openOfflineDb();const result=await new Promise<OfflineStory|null>((resolve,reject)=>{const request=db.transaction('stories','readonly').objectStore('stories').get(id);request.onsuccess=()=>resolve((request.result as OfflineStory)||null);request.onerror=()=>reject(request.error);});db.close();return result;}
async function listOfflineStoryIds():Promise<string[]>{const db=await openOfflineDb();const ids=await new Promise<string[]>((resolve,reject)=>{const request=db.transaction('stories','readonly').objectStore('stories').getAllKeys();request.onsuccess=()=>resolve((request.result as IDBValidKey[]).map(String));request.onerror=()=>reject(request.error);});db.close();return ids;}
async function listOfflineStories():Promise<OfflineStory[]>{const db=await openOfflineDb();const stories=await new Promise<OfflineStory[]>((resolve,reject)=>{const request=db.transaction('stories','readonly').objectStore('stories').getAll();request.onsuccess=()=>resolve((request.result as OfflineStory[])||[]);request.onerror=()=>reject(request.error);});db.close();return stories;}
async function deleteOfflineStory(id:string):Promise<void>{const db=await openOfflineDb();await new Promise<void>((resolve,reject)=>{const tx=db.transaction('stories','readwrite');tx.objectStore('stories').delete(id);tx.oncomplete=()=>resolve();tx.onerror=()=>reject(tx.error||new Error('Could not remove the offline copy.'));tx.onabort=()=>reject(tx.error||new Error('Removing the offline copy was interrupted.'));});db.close();}

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [comics, setComics] = useState<Comic[]>(sample);
  const [page, setPage] = useState<Page>('home');
  const [selected, setSelected] = useState<Comic | null>(null);
  const [selectedChapter, setSelectedChapter] = useState<StoryContent['chapters'][number] | null>(null);
  const [selectedEpisodeNumber, setSelectedEpisodeNumber] = useState(1);
  const [autoScrollEnabled, setAutoScrollEnabled] = useState(false);
  const [autoScrollSpeed, setAutoScrollSpeed] = useState(2);
  const [audioPlaying, setAudioPlaying] = useState(false);
  const [audioPaused, setAudioPaused] = useState(false);
  const [audioLoading, setAudioLoading] = useState(false);
  const [breakReminderOpen, setBreakReminderOpen] = useState(false);
  const activeUseSecondsRef = useRef(0);
  const [audioVoice, setAudioVoice] = useState(() => localStorage.getItem('pn-audio-voice') || 'en-US-AriaNeural');
  const narrationAudioRef = useRef<HTMLAudioElement | null>(null);
  const comicReaderRef = useRef<HTMLDivElement | null>(null);
  const offlineObjectUrls = useRef<string[]>([]);
  const narrationCancelledRef = useRef(false);
  const lastAudioSaveRef = useRef<Record<string,number>>({});
  const currentAudioChapterRef = useRef(1);
  const [recommendedSelection, setRecommendedSelection] = useState('');
  const [creator, setCreator] = useState<Profile | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [submissionProgress, setSubmissionProgress] = useState('');
  const [message, setMessage] = useState('');
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authEmail, setAuthEmail] = useState('');
  const [authBusy, setAuthBusy] = useState(false);
  const [theme, setTheme] = useState<'dark' | 'light'>(() =>
    localStorage.getItem('pn-theme') === 'light' ? 'light' : 'dark'
  );
  const [query, setQuery] = useState('');
  const [homeStoryTab, setHomeStoryTab] = useState<'Novel'|'Comic'>('Novel');
  const [homeGenre, setHomeGenre] = useState('All');
  const [libraryTab, setLibraryTab] = useState<'Saved' | 'Reading' | 'Downloads' | 'Collections'>('Saved');
  const [libraryRefreshing, setLibraryRefreshing] = useState(false);
  const [saved, setSaved] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem('pn-saved-stories')||'[]'); } catch { return []; } });
  const [downloadedIds, setDownloadedIds] = useState<string[]>([]);
  const [offlineStories, setOfflineStories] = useState<OfflineStory[]>([]);
  const [offlineCoverUrls, setOfflineCoverUrls] = useState<Record<string,string>>({});
  const [downloadingId, setDownloadingId] = useState('');
  const [downloadProgress, setDownloadProgress] = useState<{id:string;done:number;total:number}|null>(null);
  const [installPrompt, setInstallPrompt] = useState<any>(null);
  const [isInstalled, setIsInstalled] = useState(() =>
    window.matchMedia('(display-mode: standalone)').matches || Boolean((navigator as any).standalone)
  );
  const [showInstall, setShowInstall] = useState(false);
  const [writerTitle, setWriterTitle] = useState('');
  const [writerSynopsis, setWriterSynopsis] = useState('');
  const [scheduleAt, setScheduleAt] = useState('');
  const [chapterScheduleAt, setChapterScheduleAt] = useState('');
  const [contentWarnings, setContentWarnings] = useState<string[]>([]);
  const [manageContentWarnings, setManageContentWarnings] = useState<string[]>([]);
  const [readingLists, setReadingLists] = useState<any[]>([]);
  const [newReadingListTitle, setNewReadingListTitle] = useState('');
  const [addingToList, setAddingToList] = useState('');
  const [writerAnalytics, setWriterAnalytics] = useState<any>(null);
  const [challenge, setChallenge] = useState<any>(null);
  const [continueReading, setContinueReading] = useState<any>(null);
  const [bookmarks, setBookmarks] = useState<any[]>([]);
  const [pushEnabled, setPushEnabled] = useState(false);
  const [challengeBusy, setChallengeBusy] = useState(false);
  const [writerGenre, setWriterGenre] = useState<string[]>(['Fantasy']);
  const [writerTags, setWriterTags] = useState('');
  const [adminQueue, setAdminQueue] = useState<Comic[]>([]);
  const [adminPin, setAdminPin] = useState('');
  const [groqKeyInput, setGroqKeyInput] = useState('');
  const [groqKeyConfigured, setGroqKeyConfigured] = useState(false);
  const [groqKeySaving, setGroqKeySaving] = useState(false);
  const [paystackPublicKeyInput, setPaystackPublicKeyInput] = useState('');
  const [paystackSecretKeyInput, setPaystackSecretKeyInput] = useState('');
  const [paystackTestConfigured, setPaystackTestConfigured] = useState(false);
  const [paystackTestSaving, setPaystackTestSaving] = useState(false);
  const [paystackWebhookSecretInput, setPaystackWebhookSecretInput] = useState('');
  const [paystackWebhookConfigured, setPaystackWebhookConfigured] = useState(false);
  const [paystackWebhookSaving, setPaystackWebhookSaving] = useState(false);
  const [adminAiGenres, setAdminAiGenres] = useState<string[]>(['Fantasy']);
  const [adminAiPremise, setAdminAiPremise] = useState('');
  const [adminAiChapterCount, setAdminAiChapterCount] = useState(10);
  const [adminAiWords, setAdminAiWords] = useState(500);
  const [adminAiBusy, setAdminAiBusy] = useState(false);
  const [adminAiProgress, setAdminAiProgress] = useState('');
  const [adminAiStoryId, setAdminAiStoryId] = useState('');
  const [adminAiTitle, setAdminAiTitle] = useState('');
  const [adminAiOutline, setAdminAiOutline] = useState<{title:string;summary:string}[]>([]);
  const [adminAiNextChapter, setAdminAiNextChapter] = useState(1);
  const [adminAiCoverPrompt, setAdminAiCoverPrompt] = useState('');
  const [adminAiPublished, setAdminAiPublished] = useState(false);
  const [newPin, setNewPin] = useState('');
  const [vipOpen, setVipOpen] = useState(false);
  const [subscriptionPromptOpen, setSubscriptionPromptOpen] = useState(false);
  const [rewards, setRewards] = useState<Rewards>({coins:0,votes:0,chapterVouchers:0,welcomeExpiresAt:''});
  const [pinGateOpen, setPinGateOpen] = useState(false);
  const [pinSetupMode, setPinSetupMode] = useState(false);
  const [pinInput, setPinInput] = useState('');
  const [pinVerified, setPinVerified] = useState(false);
  const [dailyClaimBusy, setDailyClaimBusy] = useState(false);
  const [nameRequired, setNameRequired] = useState(false);
  const [readerAgreementAccepted, setReaderAgreementAccepted] = useState(false);
  const [authorAgreementAccepted, setAuthorAgreementAccepted] = useState(false);
  const [agreementKind, setAgreementKind] = useState<'reader'|'author'|null>(null);
  const [agreementBusy, setAgreementBusy] = useState(false);
  const [agreementLoaded, setAgreementLoaded] = useState(false);
  const [nameInput, setNameInput] = useState('');
  const [preferenceStep, setPreferenceStep] = useState(true);
  const [genderPreference, setGenderPreference] = useState('');
  const [genrePreferences, setGenrePreferences] = useState<string[]>([]);
  const [editProfileOpen, setEditProfileOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [avatarData, setAvatarData] = useState('');
  const [avatarContentType, setAvatarContentType] = useState('image/jpeg');
  const [avatarPreview, setAvatarPreview] = useState('');
  const [avatarFrame, setAvatarFrame] = useState('gold');
  const [writerStoryType, setWriterStoryType] = useState<'comic'|'novel'>('comic');
  const [writerCoverData, setWriterCoverData] = useState('');
  const [writerCoverType, setWriterCoverType] = useState('image/jpeg');
  const [writerCoverPreview, setWriterCoverPreview] = useState('');
  const [writerPanels, setWriterPanels] = useState<File[]>([]);
  const [writerChapters, setWriterChapters] = useState<WriterChapter[]>([{title:'Chapter 1',content:''}]);
  const [storyContent, setStoryContent] = useState<StoryContent>({panels:[],chapters:[]});
  const [myStories, setMyStories] = useState<Comic[]>([]);
  const [managedStory, setManagedStory] = useState<Comic|null>(null);
  const [manageTitle, setManageTitle] = useState('');
  const [manageSynopsis, setManageSynopsis] = useState('');
  const [manageGenre, setManageGenre] = useState<string[]>(['Fantasy']);
  const [manageTags, setManageTags] = useState('');
  const [manageCoverData, setManageCoverData] = useState('');
  const [manageCoverType, setManageCoverType] = useState('image/jpeg');
  const [manageCoverPreview, setManageCoverPreview] = useState('');
  const [manageChapters, setManageChapters] = useState<WriterChapter[]>([{title:'',content:''}]);
  const [managePanels, setManagePanels] = useState<File[]>([]);
  const [manageTab, setManageTab] = useState<'Drafts'|'Published'|'Scheduled'|'Trash Bin'|'Info Settings'>('Drafts');
  const [chapterListSearch, setChapterListSearch] = useState('');
  const [chapterListSort, setChapterListSort] = useState<'newest'|'oldest'|'title'>('newest');
  const [chapterEditingId, setChapterEditingId] = useState('');
  const [chapterOriginalStatus, setChapterOriginalStatus] = useState('draft');
  const [chapterTitle, setChapterTitle] = useState('');
  const [chapterText, setChapterText] = useState('');
  const [chapterThoughts, setChapterThoughts] = useState('');
  const [chapterPreview, setChapterPreview] = useState(false);
  const [chapterDraftSavedAt, setChapterDraftSavedAt] = useState('');
  const [chapterCloudStatus, setChapterCloudStatus] = useState('');
  const lastCloudDraftSignature = useRef('');
  const activeChapterDraftKey = useRef('');

  const isOwner = user?.email?.toLowerCase() === OWNER_EMAIL;
  const isSignedIn = Boolean(user);
  const visibleComics = useMemo(
    () =>
      comics.filter(
        c =>
          c.status === 'published' &&
          (c.title + c.authorName + c.synopsis + [c.genre, ...(c.genres || []), ...(c.tags || [])].join(' '))
            .toLowerCase()
            .includes(query.toLowerCase())
      ),
    [comics, query]
  );
  const homeStories = useMemo(() => visibleComics.filter(story => (story.storyType === 'novel' ? 'Novel' : 'Comic') === homeStoryTab && (homeGenre === 'All' || (story.genres?.length ? story.genres : [story.genre || '']).some(item => item.toLowerCase() === homeGenre.toLowerCase()))), [visibleComics, homeStoryTab, homeGenre]);
  const recommendedComics = useMemo(() => {
    const preferences = profile?.genrePreferences || [];
    return comics.filter(comic =>
      comic.status === 'published' &&
      preferences.some(genre => (comic.genres?.length ? comic.genres : [comic.genre || '']).some(item => item.toLowerCase() === genre.toLowerCase()))
    );
  }, [comics, profile]);
  const featuredRecommendation = recommendedComics.find(item => item.id === recommendedSelection) || recommendedComics[0] || null;
  const episodeGroups = useMemo(() => {
    const groups = new Map<number, StoryContent['panels']>();
    for (const panel of storyContent.panels) {
      const episode = panel.episodeNumber || 1;
      groups.set(episode, [...(groups.get(episode) || []), panel]);
    }
    return [...groups.entries()].sort((a,b) => a[0] - b[0]).map(([episodeNumber, panels]) => ({episodeNumber, panels}));
  }, [storyContent.panels]);

  useEffect(() => {
    const urls:Record<string,string> = {};
    for (const item of offlineStories) {
      if (item.coverBlob) urls[item.comic.id] = URL.createObjectURL(item.coverBlob);
    }
    setOfflineCoverUrls(urls);
    return () => Object.values(urls).forEach(url => URL.revokeObjectURL(url));
  }, [offlineStories]);

  useEffect(() => {
    const off = notifications.onMessage(payload => notify(payload.notification?.title || 'You have a new Phantom Novels update.'));
    return () => off();
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (document.visibilityState !== 'visible') return;
      activeUseSecondsRef.current += 1;
      if (activeUseSecondsRef.current >= 90 * 60 && !audioPlaying && !breakReminderOpen) setBreakReminderOpen(true);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [audioPlaying, breakReminderOpen]);

  useEffect(() => {
    if (!user || isOwner || nameRequired) {
      setSubscriptionPromptOpen(false);
      return;
    }
    const promptTimer = window.setInterval(() => { if (document.visibilityState === 'visible' && !audioPlaying && page !== 'reader') setSubscriptionPromptOpen(true); }, 3 * 60 * 1000);
    return () => window.clearInterval(promptTimer);
  }, [user, isOwner, nameRequired, audioPlaying, page]);

  useEffect(() => {
    if (!user) { setContinueReading(null); return; }
    let active = true;
    api.get('/api/reading/continue').then(result => {
      if (active && result.data.comic) setContinueReading(result.data);
    }).catch(() => {});
    return () => { active = false; };
  }, [user]);

  useEffect(() => {
    if (page !== 'bookmarks' || !user) return;
    let active = true;
    api.get('/api/bookmarks').then(result => { if (active) setBookmarks(result.data.items || []); }).catch(error => { if (active) notify(error instanceof Error ? error.message : 'Bookmarks could not be loaded.'); });
    return () => { active = false; };
  }, [page, user]);

  useEffect(() => {
    if (page !== 'writer' || !user) return;
    let active=true;
    api.get('/api/my-stories').then(result=>{if(active)setMyStories(result.data.items||[]);}).catch(error=>{if(active)notify(error instanceof Error?error.message:'Your stories could not be loaded.');});
    return ()=>{active=false;};
  },[page,user]);
  useEffect(() => {
    if (page !== 'writerManage' || !managedStory) return;
    let active=true;
    setStoryContent({panels:[],chapters:[]});
    setManageTitle(managedStory.title);setManageSynopsis(managedStory.synopsis);setManageGenre(managedStory.genres?.length ? managedStory.genres : [managedStory.genre||'Fantasy']);setManageTags((managedStory.tags||[]).join(', '));setManageContentWarnings(managedStory.contentWarnings||[]);setWriterAnalytics(null);setManageCoverData('');setManageCoverPreview(managedStory.cover||'');setManageChapters([{title:'',content:''}]);setManagePanels([]);setManageTab('Drafts');
    api.get('/api/comics/'+encodeURIComponent(managedStory.id)+'/content').then(result=>{if(active){if(result.data.storyId!==managedStory.id)throw new Error('The loaded chapters do not belong to this story. Please reopen it.');setStoryContent(result.data);}}).catch(error=>{if(active)notify(error instanceof Error?error.message:'Story content could not be loaded.');});
    api.get('/api/my-stories/'+encodeURIComponent(managedStory.id)+'/analytics').then(result=>{if(active)setWriterAnalytics(result.data);}).catch(()=>{});
    return ()=>{active=false;};
  },[page,managedStory]);
  useEffect(()=>{if(!['readingLists','library'].includes(page)||!user)return;let active=true;api.get('/api/reading-lists').then(result=>{if(active)setReadingLists(result.data.items||[]);}).catch(error=>{if(active)notify(error instanceof Error?error.message:'Reading lists could not be loaded.');});return()=>{active=false;};},[page,user]);
  useEffect(() => {
    if (!['comic','chapters','reader'].includes(page) || !selected) return;
    let active = true;
    offlineObjectUrls.current.forEach(url=>URL.revokeObjectURL(url));
    offlineObjectUrls.current=[];
    setStoryContent({panels:[],chapters:[]});
    (async()=>{try{
      const cached=await getOfflineStory(selected.id);
      if(active&&cached){
        const panels=cached.content.panels.map(panel=>{
          if(!panel.blob)return panel;
          const url=URL.createObjectURL(panel.blob);offlineObjectUrls.current.push(url);return {...panel,url};
        });
        const cover=cached.coverBlob?URL.createObjectURL(cached.coverBlob):cached.comic.cover;
        if(cached.coverBlob&&cover)offlineObjectUrls.current.push(cover);
        setStoryContent({...cached.content,panels});
        setSelected({...cached.comic,cover});
        setDownloadedIds(ids=>ids.includes(selected.id)?ids:[...ids,selected.id]);
        return;
      }
      const result=await api.get('/api/comics/'+encodeURIComponent(selected.id)+'/content');
      if(active){if(result.data.storyId!==selected.id)throw new Error('The loaded chapters do not belong to this story. Please reopen it.');setStoryContent(result.data);}
    }catch(error){if(active)notify(error instanceof Error?error.message:'Story content could not be loaded.');}})();
    return () => { active = false; offlineObjectUrls.current.forEach(url=>URL.revokeObjectURL(url));offlineObjectUrls.current=[]; };
  }, [page, selected?.id]);

  useEffect(() => {
    if (page !== 'reader' || selected?.storyType !== 'comic' || !autoScrollEnabled) return;
    const pixelsPerTick = [0.35, 0.65, 1, 1.5, 2.2][autoScrollSpeed - 1] || 0.65;
    const timer = window.setInterval(() => {
      const reader = comicReaderRef.current;
      if (!reader) { setAutoScrollEnabled(false); return; }
      const readerBottom = reader.getBoundingClientRect().bottom + window.scrollY;
      const viewportBottom = window.scrollY + window.innerHeight;
      if (viewportBottom >= readerBottom - 6) { setAutoScrollEnabled(false); return; }
      window.scrollBy({ top: pixelsPerTick * 8, left: 0, behavior: 'auto' });
    }, 80);
    return () => window.clearInterval(timer);
  }, [page, selected?.id, selected?.storyType, autoScrollEnabled, autoScrollSpeed]);

  async function refreshLibraryData() {
    if (libraryRefreshing) return;
    setLibraryRefreshing(true);
    try {
      const [storyResult, offlineItems] = await Promise.all([api.get('/api/comics'), listOfflineStories()]);
      setComics(storyResult.data.items || []);
      setOfflineStories(offlineItems);
      setDownloadedIds(offlineItems.map(item=>item.comic.id));
      if (user) {
        const [progressResult, listsResult] = await Promise.all([api.get('/api/reading/continue'), api.get('/api/reading-lists')]);
        setContinueReading(progressResult.data.comic ? progressResult.data : null);
        setReadingLists(listsResult.data.items || []);
      } else {
        setContinueReading(null);
        setReadingLists([]);
      }
      notify('Your Library is up to date.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Library could not be refreshed. Please try again.');
    } finally {
      setLibraryRefreshing(false);
    }
  }

  useEffect(()=>{listOfflineStories().then(items=>{setOfflineStories(items);setDownloadedIds(items.map(item=>item.comic.id));}).catch(()=>{});},[]);
  function addToLibrary(comic:Comic){const next=saved.includes(comic.id)?saved:[...saved,comic.id];setSaved(next);localStorage.setItem('pn-saved-stories',JSON.stringify(next));notify('Added to your Library.');}
  function removeSavedStory(id:string){const next=saved.filter(item=>item!==id);setSaved(next);localStorage.setItem('pn-saved-stories',JSON.stringify(next));notify('Story removed from your saved shelf. Any offline download is kept.');}
  async function removeOfflineDownload(id:string){if(!window.confirm('Remove this downloaded copy from this device? Your saved story will remain.'))return;try{await deleteOfflineStory(id);setOfflineStories(items=>items.filter(item=>item.comic.id!==id));setDownloadedIds(ids=>ids.filter(item=>item!==id));notify('Offline copy removed. Your saved story is unchanged.');}catch(error){notify(error instanceof Error?error.message:'Could not remove this offline copy.');}}
  async function downloadStory(comic:Comic){
    if(downloadingId)return;
    setDownloadingId(comic.id);
    setDownloadProgress({id:comic.id,done:0,total:0});
    try{
      const result=await api.get('/api/comics/'+encodeURIComponent(comic.id)+'/offline');
      const payload=result.data as {cover?:string;chapters?:StoryContent['chapters'];panels?:{id:string;panelNumber:number}[]};
      const sourcePanels=payload.panels||[];
      setDownloadProgress({id:comic.id,done:0,total:sourcePanels.length});
      const panels=[] as StoryContent['panels'];
      for(const panel of sourcePanels){
        const asset=await api.get('/api/comics/'+encodeURIComponent(comic.id)+'/offline-panel/'+panel.panelNumber);
        const url=String(asset.data?.url||'');
        if(!url)throw new Error('A comic panel could not be prepared. No incomplete offline copy was saved; please try again.');
        panels.push({id:panel.id,panelNumber:panel.panelNumber,url});
      }
      if(comic.storyType!=='novel'&&sourcePanels.length===0)throw new Error('No comic panels were returned for this download. Please refresh and try again.');
      let coverBlob:Blob|undefined;
      if(payload.cover){try{coverBlob=await fetchOfflineImage(payload.cover);}catch{throw new Error('The cover image could not be saved for offline use. No download was saved; please try again.');}}
      let totalBytes=coverBlob?.size||0;
      const cachedPanels:StoryContent['panels']=[];
      for(const panel of panels){
        const blob=await fetchOfflineImage(panel.url);
        totalBytes+=blob.size;
        if(totalBytes>200*1024*1024)throw new Error('This story is larger than the 200 MB offline limit. No incomplete download was saved.');
        cachedPanels.push({...panel,blob});
        setDownloadProgress({id:comic.id,done:cachedPanels.length,total:sourcePanels.length});
      }
      const offlineComic={...comic,cover:payload.cover||undefined};
      const offlineContent:StoryContent={chapters:payload.chapters||[],panels:cachedPanels};
      const savedAt=new Date().toISOString();
      await putOfflineStory({comic:offlineComic,content:offlineContent,coverBlob,savedAt});
      const nextSaved=saved.includes(comic.id)?saved:[...saved,comic.id];
      setSaved(nextSaved);
      localStorage.setItem('pn-saved-stories',JSON.stringify(nextSaved));
      setDownloadedIds(ids=>ids.includes(comic.id)?ids:[...ids,comic.id]);
      setOfflineStories(items=>[...items.filter(item=>item.comic.id!==comic.id),{comic:offlineComic,content:offlineContent,coverBlob,savedAt}]);
      notify('Download saved. Open it from Library → Downloads.');
    }catch(error){
      notify(error instanceof Error?error.message:'Download failed. Please try again with a stable connection.');
    }finally{
      setDownloadingId('');
      setDownloadProgress(null);
    }
  }

  useEffect(() => {
    if (page !== 'missions' || !user) return;
    let active = true;
    Promise.all([api.get('/api/reading/challenge'), api.get('/api/notifications/preferences')]).then(([progress, prefs]) => {
      if (active) { setChallenge(progress.data); setPushEnabled(Boolean(prefs.data.enabled)); }
    }).catch(error => { if (active) notify(error instanceof Error ? error.message : 'Could not load your reading challenge.'); });
    return () => { active = false; };
  }, [page, user]);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    localStorage.setItem('pn-theme', theme);
  }, [theme]);

  useEffect(() => {
    const displayMode = window.matchMedia('(display-mode: standalone)');
    const syncInstalledState = () => {
      const installed = displayMode.matches || Boolean((navigator as any).standalone);
      setIsInstalled(installed);
      if (installed) setInstallPrompt(null);
    };
    const handler = (event: Event) => {
      event.preventDefault();
      if (!displayMode.matches && !(navigator as any).standalone) setInstallPrompt(event);
    };
    const installedHandler = () => {
      setIsInstalled(true);
      setInstallPrompt(null);
      notify('Phantom Novels has been installed.');
    };
    window.addEventListener('beforeinstallprompt', handler);
    window.addEventListener('appinstalled', installedHandler);
    window.addEventListener('pageshow', syncInstalledState);
    document.addEventListener('visibilitychange', syncInstalledState);
    displayMode.addEventListener?.('change', syncInstalledState);
    syncInstalledState();
    return () => {
      window.removeEventListener('beforeinstallprompt', handler);
      window.removeEventListener('appinstalled', installedHandler);
      window.removeEventListener('pageshow', syncInstalledState);
      document.removeEventListener('visibilitychange', syncInstalledState);
      displayMode.removeEventListener?.('change', syncInstalledState);
    };
  }, []);

  useEffect(() => {
    const unsubscribe = auth.onAuthStateChange((nextUser) => {
      setUser(nextUser as User | null);
      if (!nextUser) {
        setProfile(null);
        setNameRequired(false);
        setPage('home');
      }
    });
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (!user) {
      setReaderAgreementAccepted(false); setAuthorAgreementAccepted(false); setAgreementLoaded(false); setAgreementKind(null);
      setProfile(null);
      return;
    }
    let active = true;
    api.get('/api/agreements').then(result => {
      if (!active) return;
      setReaderAgreementAccepted(Boolean(result.data.reader));
      setAuthorAgreementAccepted(Boolean(result.data.author));
      setAgreementLoaded(true);
      if (!result.data.reader && localStorage.getItem('pn-reader-rights-deferred') !== user.userId) setAgreementKind('reader');
    }).catch(() => { if (active) setAgreementLoaded(true); });
    api.get('/api/me').then(me => {
      if (!active) return;
      setProfile(me.data.profile);
      if (me.data.profile?.genrePreferences?.length) setPage('recommended');
      setNameRequired(!me.data.profile);
      if (!me.data.profile) setNameInput('');
      setSaved(me.data.saved || []);
      setRewards(me.data.rewards || {coins:5,votes:5,chapterVouchers:1,welcomeExpiresAt:''});
      if (me.data.audioAccess?.requiresSubscription) {
        setPage('privileges');
        setVipOpen(true);
      }
    }).catch(error => {
      if (active) setMessage(error instanceof Error ? error.message : 'Could not load your account.');
    });
    return () => { active = false; };
  }, [user?.userId]);

  useEffect(() => {
    let active = true;
    async function start() {
      try {
        const restored = await auth.getUser();
        if (!active) return;
        setUser(restored as User | null);
        const comicResponse = await api.get('/api/comics');
        if (active) setComics(comicResponse.data.items || []);
      } catch (error) {
        if (active) setMessage(error instanceof Error ? error.message : 'Could not load your account.');
      } finally {
        if (active) setLoading(false);
      }
    }
    start();
    return () => { active = false; };
  }, []);

  function notify(text: string) {
    setMessage(text);
    window.setTimeout(() => setMessage(''), 3500);
  }
  async function saveAudioProgress(comic:Comic, chapterNumber:number, audioPosition:number) {
    if (!user) return;
    const safePosition = Math.max(0, Math.floor(audioPosition));
    try {
      await api.post('/api/reading/progress', {comicId:comic.id, chapterNumber, audioPosition:safePosition});
      setContinueReading((current:any) => ({...(current || {}), comic, progress:{...(current?.progress || {}), comicId:comic.id, chapterNumber, audioPosition:safePosition, updatedAt:new Date().toISOString()}}));
    } catch {}
  }
  function stopNarration() {
    narrationCancelledRef.current = true;
    const audio = narrationAudioRef.current;
    if (audio) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
    }
    setAudioPlaying(false);
    setAudioPaused(false);
    setAudioLoading(false);
    try { if ('mediaSession' in navigator) (navigator as any).mediaSession.playbackState = 'none'; } catch {}
  }
  function pauseNarration() {
    const audio = narrationAudioRef.current;
    if (audio && !audio.paused) {
      if (selected) void saveAudioProgress(selected, currentAudioChapterRef.current, audio.currentTime);
      audio.pause();
      setAudioPaused(true);
      setAudioPlaying(false);
      try { if ('mediaSession' in navigator) (navigator as any).mediaSession.playbackState = 'paused'; } catch {}
    }
  }
  async function playChapterAudio(index:number, chapters:StoryContent['chapters'], comic:Comic) {
    if (narrationCancelledRef.current) return;
    if (index >= chapters.length) {
      setAudioPlaying(false);
      setAudioPaused(false);
      setAudioLoading(false);
      try { if ('mediaSession' in navigator) (navigator as any).mediaSession.playbackState = 'none'; } catch {}
      notify('You have reached the end of the audiobook.');
      return;
    }
    const chapter = chapters[index];
    const number = chapter.chapterNumber ?? index + 1;
    currentAudioChapterRef.current = number;
    setAudioLoading(true);
    try {
      const result = await api.get('/api/comics/' + encodeURIComponent(comic.id) + '/audio/' + number + '/' + encodeURIComponent(audioVoice));
      if (narrationCancelledRef.current) return;
      // The backend resolves the chapter from this story ID and chapter number,
      // and stores audio under a story-specific path. Do not reject valid audio
      // based on response metadata that may be normalized by the API client.
      const audio = narrationAudioRef.current || new Audio();
      narrationAudioRef.current = audio;
      audio.onended = () => { if (!narrationCancelledRef.current) { void saveAudioProgress(comic, number, 0); void playChapterAudio(index + 1,chapters,comic); } };
      const savedPosition = continueReading?.comic?.id === comic.id && Number(continueReading?.progress?.chapterNumber) === number ? Number(continueReading?.progress?.audioPosition || 0) : 0;
      audio.onloadedmetadata = () => { if (savedPosition > 2 && Number.isFinite(audio.duration) && savedPosition < audio.duration - 2) audio.currentTime = savedPosition; };
      audio.ontimeupdate = () => {
        if (!user || !Number.isFinite(audio.currentTime)) return;
        const last = lastAudioSaveRef.current[comic.id + '_' + number] || 0;
        if (audio.currentTime - last >= 8) {
          lastAudioSaveRef.current[comic.id + '_' + number] = audio.currentTime;
          void saveAudioProgress(comic, number, audio.currentTime);
        }
      };
      audio.onerror = () => {
        if (narrationCancelledRef.current) return;
        setAudioLoading(false);
        setAudioPlaying(false);
        setAudioPaused(false);
        notify('This chapter audio could not play. Check your connection and try again.');
      };
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      audio.src = String(result.data.url || '');
      if (!audio.src) throw new Error('No MP3 audio was returned.');
      await audio.play();
      if (narrationCancelledRef.current) { audio.pause(); return; }
      setAudioLoading(false);
      setAudioPlaying(true);
      setAudioPaused(false);
      try {
        if ('mediaSession' in navigator) {
          const session = (navigator as any).mediaSession;
          session.metadata = typeof MediaMetadata !== 'undefined' ? new MediaMetadata({title:comic.title,artist:'By ' + comic.authorName,album:'Chapter ' + number + ': ' + chapter.title}) : null;
          session.playbackState = 'playing';
        }
      } catch {}
    } catch (error) {
      if (narrationCancelledRef.current) return;
      setAudioLoading(false);
      setAudioPlaying(false);
      setAudioPaused(false);
      const detail = error instanceof Error ? error.message : 'Chapter audio could not be prepared. Please try again.';
      if (detail.includes('AUDIO_SUBSCRIPTION_REQUIRED')) {
        setPage('privileges');
        setVipOpen(true);
        notify('Your 30-day free audiobook period has ended. Subscribe to continue listening.');
      } else {
        notify(detail);
      }
    }
  }
  async function playNarration(startChapterNumber?:number) {
    if (!selected) { notify('Open a published novella first.'); return; }
    const audio = narrationAudioRef.current;
    if (audioPaused && audio) {
      try {
        await audio.play();
        setAudioPaused(false);
        setAudioPlaying(true);
        try { if ('mediaSession' in navigator) (navigator as any).mediaSession.playbackState = 'playing'; } catch {}
      } catch { notify('Audio could not resume. Tap Listen to try again.'); }
      return;
    }
    const chapters = [...(storyContent.chapters || [])]
      .filter(chapter => chapter.content?.trim() && (!chapter.status || chapter.status === 'published'))
      .sort((a,b) => (a.chapterNumber ?? 0) - (b.chapterNumber ?? 0));
    if (!chapters.length) { notify('There are no published chapters to read aloud yet.'); return; }
    stopNarration();
    narrationCancelledRef.current = false;
    try {
      if ('mediaSession' in navigator) {
        const session = (navigator as any).mediaSession;
        session.metadata = typeof MediaMetadata !== 'undefined' ? new MediaMetadata({title:selected.title,artist:'By ' + selected.authorName,album:'Phantom Novels'}) : null;
        session.setActionHandler('play', () => { const current = narrationAudioRef.current; if (current) { void current.play().then(() => { setAudioPaused(false); setAudioPlaying(true); session.playbackState='playing'; }); } });
        session.setActionHandler('pause', () => pauseNarration());
        session.setActionHandler('stop', () => stopNarration());
        session.playbackState = 'playing';
      }
    } catch {}
    let startIndex = startChapterNumber ? Math.max(0, chapters.findIndex(chapter => (chapter.chapterNumber ?? 0) === startChapterNumber)) : 0;
    try {
      if (startChapterNumber) { await playChapterAudio(startIndex,chapters,selected); return; }
      const saved = await api.get('/api/reading/progress/' + encodeURIComponent(selected.id));
      const progress = saved.data.progress;
      if (progress) {
        setContinueReading({comic:selected,progress});
        const found = chapters.findIndex(chapter => (chapter.chapterNumber ?? 0) === Number(progress.chapterNumber));
        if (found >= 0) startIndex = found;
      }
    } catch {}
    await playChapterAudio(startIndex,chapters,selected);
  }
  function navigate(next: Page) {
    if (next === 'writer' && user && !readerAgreementAccepted) { setAgreementKind('reader'); return; }
    if (next === 'writer' && user && !authorAgreementAccepted) { setAgreementKind('author'); return; }
    if (next === 'admin') {
      if (!isOwner) { notify('Owner access only.'); return; }
      if (!pinVerified) { void openAdminGate(); return; }
      void loadQueue();
    }
    setPage(next);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }
  function signIn() {
    setAuthModalOpen(true);
  }
  async function signInWithGoogle() {
    setAuthBusy(true);
    try {
      await auth.signInWithGoogle();
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Google sign-in could not start.');
      setAuthBusy(false);
    }
  }
  async function signInWithEmail() {
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(authEmail.trim())) {
      notify('Enter a valid email address.');
      return;
    }
    setAuthBusy(true);
    try {
      await auth.signInWithEmail(authEmail);
      setAuthModalOpen(false);
      setAuthEmail('');
      notify('Check your email for your secure sign-in link.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Email sign-in could not be sent.');
    } finally {
      setAuthBusy(false);
    }
  }
  async function signOut() {
    await auth.signOut();
    setUser(null);
    setProfile(null);
    setAdminPin(''); setPinVerified(false); setPinGateOpen(false);
    setPage('home');
    notify('You have signed out.');
  }
  async function loadQueue(pinOverride?: string) {
    try {
      const result = await api.post('/api/admin/queue', { pin: pinOverride ?? adminPin });
      setAdminQueue(result.data.items || []);
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : 'Could not load the review queue.'
      );
    }
  }
  async function runAdminAiChapters(storyId:string, outline:{title:string;summary:string}[], startAt:number) {
    for (let chapterNumber=startAt; chapterNumber<=outline.length; chapterNumber++) {
      setAdminAiProgress('Writing Chapter '+chapterNumber+' of '+outline.length+'…');
      await api.post('/api/admin/ai/generate-chapter',{
        pin:adminPin,storyId,chapterNumber,wordsPerChapter:adminAiWords
      });
      setAdminAiNextChapter(chapterNumber+1);
    }
    setAdminAiProgress('Publishing your completed story…');
    await api.post('/api/admin/ai/publish-story',{pin:adminPin,storyId});
    setAdminAiPublished(true);
    setAdminAiNextChapter(outline.length+1);
    setAdminAiProgress('Published successfully — '+outline.length+' chapters are now available.');
    notify('Your AI story has been published on Phantom Novels.');
  }
  async function generateAdminStory() {
    if (!adminAiGenres.length) { notify('Choose at least one genre.'); return; }
    setAdminAiBusy(true);
    setAdminAiPublished(false);
    setAdminAiStoryId('');
    setAdminAiOutline([]);
    setAdminAiNextChapter(1);
    setAdminAiProgress('Creating your story concept and chapter outline…');
    try {
      const result = await api.post('/api/admin/ai/create-story',{
        pin:adminPin,genres:adminAiGenres,premise:adminAiPremise,
        chapterCount:adminAiChapterCount,wordsPerChapter:adminAiWords
      });
      const storyId = String(result.data.storyId || '');
      const outline = result.data.outline as {title:string;summary:string}[];
      setAdminAiStoryId(storyId);
      setAdminAiTitle(String(result.data.title || ''));
      setAdminAiOutline(outline);      setAdminAiCoverPrompt(String(result.data.coverPrompt || ''));      await runAdminAiChapters(storyId,outline,1);    } catch (error) {      setAdminAiProgress('Generation paused. Your saved progress can be continued below.');      notify(error instanceof Error ? error.message : 'The story could not be generated.');    } finally {      setAdminAiBusy(false);
    }
  }
  async function continueAdminStory() {
    if (!adminAiStoryId || !adminAiOutline.length || adminAiNextChapter>adminAiOutline.length) return;
    setAdminAiBusy(true);
    try {
      await runAdminAiChapters(adminAiStoryId,adminAiOutline,adminAiNextChapter);
    } catch (error) {
      setAdminAiProgress('Generation paused. You can retry from the next unfinished chapter.');
      notify(error instanceof Error ? error.message : 'Chapter generation could not continue.');
    } finally {
      setAdminAiBusy(false);
    }
  }
  async function claimDisplayName() {
    const displayName = nameInput.trim();
    if (displayName.length < 3 || displayName.length > 24) { notify('Choose a name between 3 and 24 characters.'); return; }
    if (!genderPreference) { notify('Choose a gender preference to continue.'); return; }
    if (genrePreferences.length === 0) { notify('Choose at least one genre you enjoy.'); return; }
    setBusy(true);
    try { const result = await api.post('/api/profile/claim-name', { displayName, genderPreference, genrePreferences }); setProfile(result.data.profile); setRewards(result.data.rewards); setNameRequired(false); setPreferenceStep(false); setRecommendedSelection(''); setPage('recommended'); notify('Your Phantom profile is ready. Here are stories picked for your genres.'); }
    catch (error) { notify(error instanceof Error ? error.message : 'That name could not be reserved. Try another.'); }
    finally { setBusy(false); }
  }
  function chooseAvatar(file?: File) {
    if (!file) return;
    if (!['image/jpeg','image/png','image/webp'].includes(file.type)) { notify('Choose a JPG, PNG or WebP picture.'); return; }
    if (file.size > 2 * 1024 * 1024) { notify('Profile pictures must be 2 MB or smaller.'); return; }
    const reader = new FileReader();
    reader.onload = () => { const value = String(reader.result || ''); setAvatarData(value.split(',')[1] || ''); setAvatarContentType(file.type); setAvatarPreview(value); };
    reader.readAsDataURL(file);
  }
  async function saveProfile() {
    if (editName.trim().length < 3 || editName.trim().length > 24) { notify('Your name must be 3 to 24 characters.'); return; }
    setBusy(true);
    try { const result = await api.post('/api/profile/update', { displayName: editName.trim(), avatarData: avatarData || undefined, contentType: avatarContentType, avatarFrame }); setProfile(result.data.profile); setEditProfileOpen(false); setAvatarData(''); setAvatarPreview(''); notify('Your profile has been updated.'); }
    catch (error) { notify(error instanceof Error ? error.message : 'Profile could not be updated.'); }
    finally { setBusy(false); }
  }
  async function createComic(event: React.FormEvent) {
    event.preventDefault();
    const cleanTitle = writerTitle.trim();
    const cleanSynopsis = writerSynopsis.trim();
    const cleanTags = [...new Set(writerTags.split(',').map(tag => tag.trim().replace(/^#/,'').toLowerCase()).filter(Boolean))];
    if (!cleanTitle || !cleanSynopsis) {
      notify('Add a title and synopsis first.');
      return;
    }
    if (cleanTitle.length > 120) {
      notify('Story titles can be no longer than 120 characters.');
      return;
    }
    if (writerGenre.length < 1 || writerGenre.length > 3) {
      notify('Choose between 1 and 3 genres.');
      return;
    }
    if (writerTags.length > 240 || cleanTags.length > 10) {
      notify('Use no more than 10 tags within the 240-character limit.');
      return;
    }
    if (writerStoryType === 'novel' && writerChapters.some(chapter => chapter.title.trim().length > 120 || chapter.content.length > 50000)) {
      notify('Each chapter title must be 120 characters or less and chapter text must be 50,000 characters or less.');
      return;
    }
    if (scheduleAt) {
      const scheduledTime = new Date(scheduleAt).getTime();
      const now = Date.now();
      if (!Number.isFinite(scheduledTime) || scheduledTime < now + 5 * 60 * 1000 || scheduledTime > now + 365 * 24 * 60 * 60 * 1000) {
        notify('Choose a publication time at least 5 minutes from now and within the next year.');
        return;
      }
    }
    if (writerStoryType === 'comic' && (writerPanels.length < 45 || writerPanels.length > 50)) {
      notify('A comic episode must contain at least 45 and no more than 50 panels.');
      return;
    }
    if (writerStoryType === 'novel' && (!writerChapters.length || writerChapters.some(chapter => !chapter.title.trim() || !chapter.content.trim()))) {
      notify('Add a title and story text for every novella chapter.');
      return;
    }
    if (writerPanels.some(file => file.size > 1024 * 1024 || !['image/jpeg','image/png','image/webp'].includes(file.type))) {
      notify('Each comic panel must be a JPG, PNG or WebP image no larger than 1 MB.');
      return;
    }
    setBusy(true);
    setSubmissionProgress('Creating your story…');
    let createdStoryId = '';
    try {
      const created = await api.post('/api/comics', {
        title: cleanTitle,
        synopsis: cleanSynopsis,
        genre: writerGenre[0],
        genres: writerGenre,
        tags: cleanTags,
        storyType: writerStoryType,
        coverData: writerCoverData || undefined,
        coverContentType: writerCoverType,
        expectedPanelCount: writerStoryType === 'comic' ? writerPanels.length : 0,
        expectedChapterCount: writerStoryType === 'novel' ? writerChapters.length : 0,
        scheduleAt: scheduleAt ? new Date(scheduleAt).toISOString() : undefined,
        contentWarnings,
      });
      const storyId = created.data.id;
      createdStoryId = storyId;
      if (writerStoryType === 'comic') {
        for (let start = 0; start < writerPanels.length; start += 5) {
          setSubmissionProgress('Preparing panels ' + (start + 1) + '–' + Math.min(start + 5, writerPanels.length) + ' of ' + writerPanels.length + '…');
          const batch = await Promise.all(writerPanels.slice(start,start+5).map((file,index) => new Promise<{panelNumber:number;data:string;contentType:string}>((resolve,reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve({panelNumber:start+index+1,data:String(reader.result || '').split(',')[1] || '',contentType:file.type});
            reader.onerror = () => reject(new Error('A panel image could not be read. Please choose it again.'));
            reader.readAsDataURL(file);
          })));
          await api.post('/api/comics/' + encodeURIComponent(storyId) + '/content', {storyType:'comic',panels:batch});
          setSubmissionProgress('Uploaded ' + Math.min(start + 5, writerPanels.length) + ' of ' + writerPanels.length + ' panels.');
        }
      } else {
        setSubmissionProgress('Uploading ' + writerChapters.length + ' novella chapters…');
        await api.post('/api/comics/' + encodeURIComponent(storyId) + '/content', {storyType:'novel',chapters:writerChapters});
      }
      setSubmissionProgress('Finishing your submission…');
      setWriterTitle('');
      setScheduleAt('');
      setSubmissionProgress('');
      setWriterSynopsis('');
      setWriterCoverData('');
      setWriterCoverPreview('');
      setWriterCoverType('image/jpeg');
      setWriterTags('');
      setContentWarnings([]);
      setWriterGenre(['Fantasy']);
      setWriterPanels([]);
      setWriterChapters([{title:'Chapter 1',content:''}]);
      notify(`${writerStoryType === 'comic' ? 'Comic with ' + writerPanels.length + ' panels' : 'Novella with ' + writerChapters.length + ' chapters'} submitted. It will stay private until the owner reviews it.`);
      navigate('writer');
    } catch (error) {
      const detail = error as {message?:string;response?:{data?:{error?:string;message?:string}}};
      const message = detail.response?.data?.error || detail.response?.data?.message || detail.message || 'Story could not be submitted. Please check the required fields and try again.';
      if (createdStoryId) {
        setSubmissionProgress('Content upload needs attention for story ' + createdStoryId + '.');
        notify('Your story record was created, but its content upload did not finish. Check My Stories before submitting it again. ' + message);
      } else {
        setSubmissionProgress('Submission did not complete. Your form is still here so you can try again.');
        notify(message);
      }
    } finally {
      setBusy(false);
    }
  }
  async function saveManagedStory(event:React.FormEvent) {
    event.preventDefault();
    if(!managedStory || busy)return;
    const cleanTitle=manageTitle.trim();
    const cleanSynopsis=manageSynopsis.trim();
    const cleanTags=[...new Set(manageTags.split(',').map(tag=>tag.trim().replace(/^#/,'').toLowerCase()).filter(Boolean))];
    if(!cleanTitle || cleanTitle.length>120){notify('Enter a story title between 1 and 120 characters.');return;}
    if(!cleanSynopsis){notify('Add a synopsis before saving.');return;}
    if(manageGenre.length<1 || manageGenre.length>3){notify('Choose between 1 and 3 genres.');return;}
    if(manageTags.length>240 || cleanTags.length>10){notify('Use no more than 10 tags within the 240-character limit.');return;}
    setBusy(true);
    try {
      const result=await api.patch('/api/comics/'+encodeURIComponent(managedStory.id),{title:cleanTitle,synopsis:cleanSynopsis,genre:manageGenre[0],genres:manageGenre,tags:cleanTags,contentWarnings:manageContentWarnings,coverData:manageCoverData||undefined,coverContentType:manageCoverType});
      const refreshed={...managedStory,title:cleanTitle,synopsis:cleanSynopsis,genre:manageGenre[0],genres:manageGenre,tags:cleanTags,contentWarnings:manageContentWarnings,cover:result.data.cover||managedStory.cover};
      setManagedStory(refreshed);setMyStories(items=>items.map(item=>item.id===refreshed.id?refreshed:item));setManageCoverData('');setManageCoverPreview('');notify('Story details saved.');
    } catch(error){notify(error instanceof Error?error.message:'Story details could not be saved.');}
    finally{setBusy(false);}
  }
  function openChapterEditor(chapter?:StoryContent['chapters'][number]) {
    const draftKey = 'pn-chapter-draft:' + (user?.userId||'guest') + ':' + (managedStory?.id||'story') + ':' + (chapter?.id||'new');
    activeChapterDraftKey.current = draftKey;
    lastCloudDraftSignature.current = '';
    setChapterCloudStatus('');
    let recovered = false;
    try { const saved = JSON.parse(localStorage.getItem(draftKey)||'null'); if(saved && typeof saved.title==='string' && typeof saved.content==='string' && saved.updatedAt) { setChapterTitle(saved.title); setChapterText(saved.content); setChapterThoughts(typeof saved.authorThoughts==='string'?saved.authorThoughts:''); setChapterDraftSavedAt(saved.updatedAt); recovered=true; } } catch { /* Ignore unreadable recovery copy. */ }
    setChapterEditingId(chapter?.id || '');
    setChapterOriginalStatus(chapter?.status || 'draft');
    if(!recovered) { setChapterTitle(chapter?.title || `Chapter ${storyContent.chapters.length + 1}`); setChapterText(chapter?.content || ''); setChapterThoughts(chapter?.authorThoughts || ''); }
    setChapterScheduleAt(chapter?.status==='scheduled'?chapter.scheduleAt?.slice(0,16)||'':'');
    setChapterPreview(false);
    navigate('writerChapter');
  }
  async function refreshManagedStoryContent() {
    if (!managedStory || busy) return;
    setBusy(true);
    try {
      const result = await api.get('/api/comics/' + encodeURIComponent(managedStory.id) + '/content');
      if (result.data.storyId !== managedStory.id) throw new Error('The refreshed chapters do not belong to this story.');
      setStoryContent(result.data);
      notify('Chapter list refreshed.');
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Chapter list could not be refreshed.');
    } finally {
      setBusy(false);
    }
  }

  async function saveChapter(status:'draft'|'published'|'scheduled') {
    if(!managedStory || busy)return;
    const cleanTitle=chapterTitle.trim(), cleanContent=chapterText.trim(), cleanThoughts=chapterThoughts.trim();
    if(!cleanTitle||!cleanContent){notify('Add a chapter title and write your chapter first.');return;}
    if(cleanTitle.length>120){notify('Chapter titles must be 120 characters or fewer.');return;}
    if(cleanContent.length>50000){notify('Chapter text must be 50,000 characters or fewer.');return;}
    if(cleanThoughts.length>5000){notify("Author's Thoughts must be 5,000 characters or fewer.");return;}
    let scheduledAt:string|undefined;
    if(status==='scheduled'){
      const selectedTime=new Date(chapterScheduleAt).getTime();
      const now=Date.now();
      if(!chapterScheduleAt||!Number.isFinite(selectedTime)){notify('Choose a valid publication date and time.');return;}
      if(selectedTime<now+5*60*1000){notify('Choose a time at least 5 minutes from now.');return;}
      if(selectedTime>now+365*24*60*60*1000){notify('Scheduling is limited to one year ahead.');return;}
      scheduledAt=new Date(selectedTime).toISOString();
    }
    setBusy(true);
    try {
      await api.post('/api/comics/'+encodeURIComponent(managedStory.id)+'/chapters',{chapterId:chapterEditingId||undefined,title:cleanTitle,content:cleanContent,authorThoughts:cleanThoughts,status,scheduleAt:scheduledAt});
      const draftBase = 'pn-chapter-draft:' + (user?.userId||'guest') + ':' + managedStory.id + ':';
      localStorage.removeItem(draftBase + (chapterEditingId||'new'));
      localStorage.removeItem(draftBase + 'new');
      activeChapterDraftKey.current = '';
      lastCloudDraftSignature.current = '';
      setChapterDraftSavedAt(''); setChapterCloudStatus('');
      const refreshed=await api.get('/api/comics/'+encodeURIComponent(managedStory.id)+'/content');
      if(refreshed.data.storyId!==managedStory.id)throw new Error('The refreshed chapters do not belong to this story.');
      setStoryContent(refreshed.data);setManageTab(status==='published'?'Published':status==='scheduled'?'Scheduled':'Drafts');setChapterPreview(false);
      notify(status==='published'?'Chapter published.':status==='scheduled'?'Chapter scheduled for publication.':'Chapter saved to Drafts.');navigate('writerManage');
    }catch(error){notify(error instanceof Error?error.message:'Chapter could not be saved.');}
    finally{setBusy(false);}
  }
  async function addManagedContent(event:React.FormEvent) {
    event.preventDefault();
    if(!managedStory)return;
    setBusy(true);
    try {
      if(managedStory.storyType==='novel'){
        const chapters=manageChapters.filter(ch=>ch.title.trim()&&ch.content.trim());
        if(!chapters.length)throw new Error('Add a chapter title and text first.');
        await api.post('/api/comics/'+encodeURIComponent(managedStory.id)+'/content',{storyType:'novel',chapters});
      } else {
        if(managePanels.length<45||managePanels.length>50)throw new Error('Upload between 45 and 50 panels for the new comic episode.');
        const existingCount=Math.max(0,...storyContent.panels.map(panel=>panel.panelNumber));
        const episodeNumber=Math.max(0,...storyContent.panels.map(panel=>panel.episodeNumber||1))+1;
        for(let start=0;start<managePanels.length;start+=5){
          const batch=await Promise.all(managePanels.slice(start,start+5).map((file,index)=>new Promise<{panelNumber:number;episodeNumber:number;episodePanelNumber:number;data:string;contentType:string}>((resolve,reject)=>{const reader=new FileReader();reader.onload=()=>resolve({panelNumber:existingCount+start+index+1,episodeNumber,episodePanelNumber:start+index+1,data:String(reader.result||'').split(',')[1]||'',contentType:file.type});reader.onerror=()=>reject(new Error('Panel could not be read.'));reader.readAsDataURL(file);})));
          await api.post('/api/comics/'+encodeURIComponent(managedStory.id)+'/content',{storyType:'comic',panels:batch});
        }
      }
      const refreshed=await api.get('/api/comics/'+encodeURIComponent(managedStory.id)+'/content');setStoryContent(refreshed.data);setManageChapters([{title:'',content:''}]);setManagePanels([]);notify('New story content added.');
    }catch(error){notify(error instanceof Error?error.message:'New content could not be added.');}
    finally{setBusy(false);}
  }
  async function follow(authorId: string) {
    if (!user) {
      notify('Sign in to follow a creator.');
      return;
    }
    try {
      const result = await api.post('/api/follow', { authorId });
      if (profile) setProfile({ ...profile, following: result.data.following });
      if (creator) setCreator({ ...creator, followers: result.data.followers });
      notify(
        result.data.followed
          ? 'You are now following this creator.'
          : 'You unfollowed this creator.'
      );
    } catch (error) {
      notify(error instanceof Error ? error.message : 'Follow action failed.');
    }
  }
  async function openCreator(authorId: string) {
    try {
      const result = await api.get(
        '/api/profile/' + encodeURIComponent(authorId)
      );
      setCreator(result.data.profile);
      navigate('creator');
    } catch (error) {
      notify(
        error instanceof Error
          ? error.message
          : 'Creator profile could not be loaded.'
      );
    }
  }
  async function decide(comicId: string, decision: 'published' | 'rejected') {
    try {
      await api.post(
        '/api/admin/comics/' + encodeURIComponent(comicId) + '/decision',
        { decision, pin: adminPin }
      );
      setAdminQueue(items => items.filter(item => item.id !== comicId));
      if (decision === 'published') {
        const refreshed = await api.get('/api/comics');
        setComics(refreshed.data.items || []);
      }
      notify(
        decision === 'published'
          ? 'Comic approved and published.'
          : 'Comic declined.'
      );
    } catch (error) {
      notify(
        error instanceof Error ? error.message : 'Moderation action failed.'
      );
    }
  }
  async function openAdminGate() {
    if (!isOwner) { notify('Owner access only.'); return; }
    setPinVerified(false);
    try { const result=await api.get('/api/admin/pin-status'); setPinSetupMode(!result.data.configured); setPinInput(''); setPinGateOpen(true); }
    catch(error){notify(error instanceof Error?error.message:'Could not open dashboard security.');}
  }
  async function submitAdminPin() {
    if (!/^\d{6,12}$/.test(pinInput)) { notify('Use a PIN with 6 to 12 digits.'); return; }
    try {
      if(pinSetupMode) await api.post('/api/admin/pin-setup',{pin:pinInput});
      else await api.post('/api/admin/pin-verify',{pin:pinInput});
      setAdminPin(pinInput); setPinVerified(true); setPinGateOpen(false); setPage('admin');
      window.scrollTo({top:0,behavior:'smooth'}); await loadQueue(pinInput);
      try { const keyStatus=await api.get('/api/admin/groq-key-status'); setGroqKeyConfigured(Boolean(keyStatus.data.configured)); } catch { setGroqKeyConfigured(false); }
      try { const paymentStatus=await api.get('/api/admin/paystack-test-status'); setPaystackTestConfigured(Boolean(paymentStatus.data.configured)); setPaystackWebhookConfigured(Boolean(paymentStatus.data.webhookConfigured)); } catch { setPaystackTestConfigured(false); setPaystackWebhookConfigured(false); }
    }
    catch(error){notify(error instanceof Error?error.message:'PIN check failed.');}
  }
  async function saveGroqKey() {
    const value=groqKeyInput.trim();
    if (!value) { notify('Enter your Groq API key first.'); return; }
    if (!pinVerified) { notify('Verify your Admin PIN first.'); return; }
    setGroqKeySaving(true);
    try {
      await api.post('/api/admin/groq-key',{pin:adminPin,apiKey:value});
      setGroqKeyInput(''); setGroqKeyConfigured(true);
      notify('Groq API key saved securely. The key itself is not shown again.');
    } catch(error) { notify(error instanceof Error?error.message:'Could not save the Groq API key.'); }
    finally { setGroqKeySaving(false); }
  }
  async function savePaystackTestCredentials() {
    const publicKey=paystackPublicKeyInput.trim();
    const secretKey=paystackSecretKeyInput.trim();
    if (!pinVerified) { notify('Verify your Admin PIN first.'); return; }
    if (!/^pk_test_[A-Za-z0-9_-]{10,}$/.test(publicKey) || !/^sk_test_[A-Za-z0-9_-]{10,}$/.test(secretKey)) {
      notify('Use both Paystack TEST keys: one pk_test_ public key and one sk_test_ secret key.'); return;
    }
    setPaystackTestSaving(true);
    try {
      await api.post('/api/admin/paystack-test-credentials',{pin:adminPin,publicKey,secretKey});
      setPaystackPublicKeyInput(''); setPaystackSecretKeyInput(''); setPaystackTestConfigured(true);
      notify('Paystack test keys saved securely. The secret key will not be shown again.');
    } catch(error) { notify(error instanceof Error?error.message:'Could not save Paystack test keys.'); }
    finally { setPaystackTestSaving(false); }
  }
  async function savePaystackWebhookSecret() {
    const signingSecret=paystackWebhookSecretInput.trim();
    if (!pinVerified) { notify('Verify your Admin PIN first.'); return; }
    if (!/^whsec_[A-Za-z0-9_-]{16,}$/.test(signingSecret)) { notify('Enter a valid Paystack test webhook signing secret.'); return; }
    setPaystackWebhookSaving(true);
    try {
      await api.post('/api/admin/paystack-test-webhook-secret',{pin:adminPin,signingSecret});
      setPaystackWebhookSecretInput(''); setPaystackWebhookConfigured(true);
      notify('Paystack test webhook signing secret saved securely.');
    } catch(error) { notify(error instanceof Error?error.message:'Could not save webhook signing secret.'); }
    finally { setPaystackWebhookSaving(false); }
  }
  async function changeAdminPin() {
    if (!/^\d{6,12}$/.test(newPin)) { notify('New PIN must contain 6 to 12 digits.'); return; }
    try { await api.post('/api/admin/pin-change',{currentPin:adminPin,newPin}); setAdminPin(newPin); setNewPin(''); notify('Admin PIN changed successfully.'); }
    catch(error){notify(error instanceof Error?error.message:'Could not change PIN.');}
  }
  async function claimDailyReward() {
    setDailyClaimBusy(true); try { const result=await api.post('/api/rewards/daily',{}); setRewards(result.data.rewards); notify('Daily reward added: 5 coins and 5 votes.'); }
    catch(error){notify(error instanceof Error?error.message:'Daily reward is not ready yet.');} finally{setDailyClaimBusy(false);}
  }
  async function installApp() {
    if (isInstalled) {
      notify('Phantom Novels is already installed on this device.');
      return;
    }
    if (installPrompt) {
      await installPrompt.prompt();
      const choice = await installPrompt.userChoice;
      if (choice?.outcome === 'accepted') setIsInstalled(true);
      setInstallPrompt(null);
      return;
    }
    notify('One-tap installation is not available in this browser. Open Phantom Novels in a supported browser such as Chrome.');
  }
  async function completeReadingChallenge() {
    if (!selected) return;
    setChallengeBusy(true);
    try {
      await api.post('/api/reading/challenge/complete', { storyId: selected.id });
      const result = await api.get('/api/reading/challenge');
      setChallenge(result.data);
      notify('Reading challenge completed for today. Well done!');
    } catch (error) { notify(error instanceof Error ? error.message : 'Could not record your reading.'); }
    finally { setChallengeBusy(false); }
  }
  async function enablePushNotifications() {
    try {
      await notifications.subscribe();
      await api.post('/api/notifications/preferences', { enabled: true });
      setPushEnabled(true);
      notify('Push notifications are enabled on this device.');
    } catch (error) { notify(error instanceof Error ? error.message : 'Notifications could not be enabled. Check your browser permission.'); }
  }
  async function disablePushNotifications() {
    try {
      await notifications.unsubscribe();
      await api.post('/api/notifications/preferences', { enabled: false });
      setPushEnabled(false);
      notify('Push notifications are turned off on this device.');
    } catch (error) { notify(error instanceof Error ? error.message : 'Notification settings could not be changed.'); }
  }
  function openChapter(chapter:StoryContent['chapters'][number]) { stopNarration(); setSelectedChapter(chapter); setAutoScrollEnabled(false); navigate('reader'); }
  function openEpisode(episodeNumber:number) { setSelectedEpisodeNumber(episodeNumber); setAutoScrollEnabled(false); navigate('reader'); }

  async function openComic(comic: Comic) {
    try {
      const cached = await getOfflineStory(comic.id);
      if (cached) {
        if (selected?.id !== comic.id) stopNarration();
        setSelected(cached.comic);
        setSelectedChapter(null);
        setSelectedEpisodeNumber(1);
        setAutoScrollEnabled(false);
        setStoryContent(cached.content);
        setDownloadedIds(ids => ids.includes(comic.id) ? ids : [...ids, comic.id]);
        navigate('comic');
        return;
      }
      if (!navigator.onLine) {
        notify('This story has no saved offline copy on this device. Connect to the internet, download it from the story page, then open it from Library → Downloads.');
        return;
      }
    } catch {
      if (!navigator.onLine) { notify('Offline storage could not be opened. Reconnect to the internet to read this story.'); return; }
    }
    if (selected?.id !== comic.id) stopNarration();
    setSelected(comic);
    setSelectedChapter(null);
    setSelectedEpisodeNumber(1);
    setAutoScrollEnabled(false);
    navigate('comic');
  }

  useEffect(() => {
    if (page !== 'writerChapter' || !managedStory || !user) return;
    const draftKey = 'pn-chapter-draft:' + user.userId + ':' + managedStory.id + ':' + (chapterEditingId || 'new');
    const timer = window.setTimeout(() => {
      const updatedAt = new Date().toISOString();
      try { localStorage.setItem(draftKey, JSON.stringify({title:chapterTitle,content:chapterText,authorThoughts:chapterThoughts,updatedAt})); setChapterDraftSavedAt(updatedAt); }
      catch { notify('Local draft storage is full. Save your chapter to your account.'); }
    }, 700);
    return () => window.clearTimeout(timer);
  }, [page,managedStory?.id,user?.userId,chapterEditingId,chapterTitle,chapterText,chapterThoughts]);

  useEffect(() => {
    if (page !== 'writerChapter' || !managedStory || !user || !chapterTitle.trim() || !chapterText.trim()) return;
    // Existing published/scheduled chapters must never be silently demoted by draft autosave.
    if (chapterEditingId && chapterOriginalStatus !== 'draft') return;
    const draftKey = 'pn-chapter-draft:' + user.userId + ':' + managedStory.id + ':' + (chapterEditingId || 'new');
    if (activeChapterDraftKey.current && activeChapterDraftKey.current !== draftKey) return;
    const signature = JSON.stringify([user.userId, managedStory.id, chapterEditingId, chapterTitle, chapterText, chapterThoughts]);
    if (signature === lastCloudDraftSignature.current) return;
    const timer = window.setTimeout(async () => {
      setChapterCloudStatus('Saving to your account…');
      try {
        const result = await api.post('/api/comics/' + encodeURIComponent(managedStory.id) + '/chapters', {
          chapterId: chapterEditingId || undefined,
          title: chapterTitle.trim(), content: chapterText.trim(), authorThoughts: chapterThoughts.trim(), status: 'draft'
        });
        if (activeChapterDraftKey.current && activeChapterDraftKey.current !== draftKey) return;
        if (!chapterEditingId && result.data?.id) {
          setChapterEditingId(result.data.id);
          activeChapterDraftKey.current = 'pn-chapter-draft:' + user.userId + ':' + managedStory.id + ':' + result.data.id;
        }
        lastCloudDraftSignature.current = signature;
        setChapterCloudStatus('Saved to your account');
      } catch {
        setChapterCloudStatus('Not synced yet · device copy saved');
      }
    }, 2500);
    return () => window.clearTimeout(timer);
  }, [page,managedStory?.id,user?.userId,chapterEditingId,chapterOriginalStatus,chapterTitle,chapterText,chapterThoughts]);

  if (loading)
    return (
      <div className="loading">
        <div className="brand-mark">✦</div>
        <p>Opening Phantom Novels…</p>
      </div>
    );

  return (
    <div className={`app-shell ${page === 'recommended' ? 'recommendation-shell' : ''}`}>
      {page !== 'recommended' && <header className="topbar">
        <button
          className="brand"
          onClick={() => navigate('home')}
          aria-label="Phantom Novels home"
        >
          <span className="brand-icon">✦</span>
          <span>
            PHANTOM <b>NOVELS</b>
            <small>READ BEYOND THE ORDINARY</small>
          </span>
        </button>
        <div className="top-actions">
          <button
            className="icon-btn"
            onClick={() => navigate('inbox')}
            aria-label="Inbox"
          >
            <Bell size={19} />
          </button>
          <button
            className="icon-btn"
            onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')}
            aria-label="Toggle theme"
          >
            {theme === 'dark' ? <Sun size={19} /> : <Moon size={19} />}
          </button>
          {!user ? (
            <button className="sign-btn" onClick={signIn}>
              <LogIn size={16} /> Sign in
            </button>
          ) : (
            <button className="avatar-mini" onClick={() => navigate('profile')}>
              {(profile?.displayName || user.name || 'P')
                .slice(0, 1)
                .toUpperCase()}
            </button>
          )}
        </div>
      </header>}

      {message && (
        <div className="toast" role="status">
          {message}
        </div>
      )}
      {authModalOpen && !user && (
        <div className="modal-backdrop" role="presentation" onClick={() => setAuthModalOpen(false)}>
          <section className="modal-card signin-choice-modal" role="dialog" aria-modal="true" aria-labelledby="signin-choice-title" onClick={event => event.stopPropagation()}>
            <button className="modal-close" aria-label="Close sign in" onClick={() => setAuthModalOpen(false)}><X size={20}/></button>
            <LogIn size={28}/>
            <h2 id="signin-choice-title">Welcome to Phantom Novels</h2>
            <p>Choose how you want to sign in or create your reader account.</p>
            <button className="gold-btn" disabled={authBusy} onClick={signInWithGoogle}>Continue with Google</button>
            <div className="signin-divider"><span>OR USE EMAIL</span></div>
            <input className="auth-email-input" type="email" autoComplete="email" value={authEmail} onChange={event=>setAuthEmail(event.target.value)} placeholder="Enter your email address"/>
            <button className="outline-btn" disabled={authBusy || !authEmail.trim()} onClick={signInWithEmail}>{authBusy ? 'Please wait…' : 'Send me a sign-in link'}</button>
            <small>We’ll email you a secure, one-time link. You can use either method.</small>
          </section>
        </div>
      )}

      <main className={`main-content ${page === 'recommended' ? 'recommendation-main' : ''}`}>
        {page === 'recommended' && (
          <section className="recommendation-screen">
            <div className="recommendation-topline">
              <div><span>SPECIALLY FOR YOU</span><h1>Recommended</h1></div>
              <div className="recommendation-actions">
                <button aria-label="Search stories" onClick={() => navigate('search')}><Search size={23}/></button>
                <button aria-label="Close recommendations" onClick={() => navigate('home')}><X size={27}/></button>
              </div>
            </div>
            {featuredRecommendation ? (
              <>
                <div className="recommendation-cover-rail" aria-label="Recommended stories">
                  {recommendedComics.map((story, index) => (
                    <button key={story.id} className={`recommendation-cover ${featuredRecommendation.id === story.id ? 'featured' : ''}`} onClick={() => setRecommendedSelection(story.id)} aria-label={`Feature ${story.title}`}>
                      {story.cover ? <img src={story.cover} alt={story.title}/> : <span className="recommendation-cover-placeholder"><BookOpen size={32}/><b>{story.title}</b></span>}
                    </button>
                  ))}
                </div>
                <div className="recommendation-featured-title">
                  <h2>{featuredRecommendation.title}</h2>
                  <div><span>▣ {featuredRecommendation.genre || 'Story'}</span><i>·</i><span>{featuredRecommendation.storyType === 'novel' ? 'Novel' : 'Comic'}</span><i>·</i><span>Published</span></div>
                </div>
                <div className="recommendation-compact-info">
                  <div className="recommendation-tags">{[...(featuredRecommendation.genres?.length ? featuredRecommendation.genres : [featuredRecommendation.genre||'']), ...(featuredRecommendation.tags || [])].filter((tag, index, all): tag is string => Boolean(tag) && all.findIndex(item => item?.toLowerCase() === tag?.toLowerCase()) === index).slice(0,5).map(tag => <span key={tag}>#{tag.toUpperCase()}</span>)}</div>
                  <button className="gold-btn" onClick={() => openComic(featuredRecommendation)}>View story <ArrowLeft className="flip" size={16}/></button>
                </div>
              </>
            ) : (
              <div className="recommendation-empty"><Sparkles size={30}/><h2>Your next favourite story is on its way</h2><p>There are no published stories matching your selected genres yet. New matching stories will appear here as they are approved.</p><button onClick={() => navigate('explore')}>Browse all stories</button></div>
            )}
          </section>
        )}

        {page === 'home' && (
          <section>
            <div className="hero">
              <div className="hero-copy">
                <span className="eyebrow">
                  <Sparkles size={14} /> THE WORLD OF STORIES
                </span>
                <h1>
                  Stories that pull
                  <br />
                  <em>you into another world.</em>
                </h1>
                <p>
                  Discover original novels and comics, follow their creators, and keep every chapter close.
                </p>
                <button
                  className="gold-btn"
                  onClick={() => navigate('explore')}
                >
                  Explore stories <Compass size={17} />
                </button>
              </div>
              <div className="hero-art">
                <div className="orbit orbit-one" />
                <div className="orbit orbit-two" />
                <div className="book-symbol">
                  <BookOpen size={78} />
                  <span>✦</span>
                </div>
              </div>
            </div>
            {continueReading?.comic && (
              <button className="continue-reading-card" onClick={() => openComic(continueReading.comic)}>
                <span className="eyebrow">PICK UP WHERE YOU LEFT OFF</span>
                <b>{continueReading.comic.title}</b>
                <small>{continueReading.progress?.chapterNumber ? 'Chapter ' + continueReading.progress.chapterNumber : 'Continue your story'}</small>
                <span className="continue-reading-action">Continue reading →</span>
              </button>
            )}
            <div className="promo-row">
              <button
                className="promo vip-promo"
                onClick={() => navigate('privileges')}
              >
                <span className="promo-icon">
                  <Crown size={24} />
                </span>
                <span>
                  <b>PHANTOM VIP</b>
                  <small>Discover your reader privileges</small>
                </span>
                <span className="promo-arrow">›</span>
              </button>
              {!isInstalled && (
                <button className="promo install-promo" onClick={installApp}>
                  <span className="promo-icon">
                    <Download size={23} />
                  </span>
                  <span>
                    <b>INSTALL PHANTOM NOVELS</b>
                    <small>Install directly on your device</small>
                  </span>
                  <span className="promo-arrow">›</span>
                </button>
              )}
            </div>
            <div className="home-story-switch" role="tablist" aria-label="Story type">
              <button className={homeStoryTab==='Novel'?'active':''} onClick={()=>setHomeStoryTab('Novel')}>Novel</button>
              <button className={homeStoryTab==='Comic'?'active':''} onClick={()=>setHomeStoryTab('Comic')}>Comic</button>
            </div>
            <div className="home-genre-rail" aria-label="Filter by genre">
              {['All','Fantasy','Romance','Horror','Action','Mystery','Adventure'].map(genre=><button key={genre} className={homeGenre===genre?'active':''} onClick={()=>setHomeGenre(genre)}>{genre}</button>)}
            </div>
            <div className="section-title">
              <div>
                <span className="eyebrow">YOUR NEXT ADVENTURE</span>
                <h2>{homeGenre==='All'?'Featured '+(homeStoryTab==='Novel'?'novels':'comics'):homeGenre+' '+(homeStoryTab==='Novel'?'novels':'comics')}</h2>
              </div>
              <button className="text-btn" onClick={() => navigate('explore')}>
                See all <ArrowLeft className="flip" size={16} />
              </button>
            </div>
            {homeStories.length ? (
              <div className="comic-grid">
                {homeStories.map(comic => (
                  <ComicCard
                    key={comic.id}
                    comic={comic}
                    onOpen={() => openComic(comic)}
                    onCreator={() => openCreator(comic.authorId)}
                  />
                ))}
              </div>
            ) : (
              <Empty
                title="The story shelf is waiting"
                text="Only reviewed and published stories appear here. No unapproved stories are displayed."
              />
            )}
            <div className="vip-strip">
              <Crown size={23} />
              <div>
                <b>Make your reading experience yours.</b>
                <span>
                  Explore Phantom VIP benefits and membership details.
                </span>
              </div>
              <button onClick={() => navigate('privileges')}>
                View privileges
              </button>
            </div>
          </section>
        )}

        {page === 'explore' && (
          <section>
            <PageHeading
              eyebrow="FIND YOUR NEXT READ"
              title="Explore stories"
              subtitle="Browse novels and comics by genre and discover their creators."
            />
            <div className="genre-pills">
              {genres.map(g => (
                <button key={g} onClick={() => setQuery(g)}>
                  {g}
                </button>
              ))}
            </div>
            <div className="section-title">
              <h2>Published stories</h2>
              <span className="muted">{visibleComics.length} available</span>
            </div>
            {visibleComics.length ? (
              <div className="comic-grid">
                {visibleComics.map(c => (
                  <ComicCard
                    key={c.id}                    comic={c}
                    onOpen={() => openComic(c)}
                    onCreator={() => openCreator(c.authorId)}
                  />
                ))}
              </div>            ) : (
              <Empty
                title="No published stories yet"
                text="New novels and comics appear here only after owner review and approval."
              />
            )}
            <div className="writer-invite">
              <div>
                <span className="eyebrow">HAVE A STORY TO TELL?</span>
                <h2>Share your own story</h2>
                <p>
                  Submit a novel or comic for review and manage it in Writer Studio.
                </p>
              </div>              <button
                className="gold-btn"                onClick={() => (user ? navigate('writer') : signIn())}
              >
                Be a writer <Plus size={17} />
              </button>
            </div>
          </section>
        )}

        {page === 'search' && (
          <section>
            <PageHeading
              eyebrow="SEARCH THE LIBRARY"
              title="Find a story"
              subtitle="Search published novels, comics and creators."
            />
            <div className="search-field">
              <Search size={19} />
              <input
                value={query}
                onChange={e => setQuery(e.target.value)}
                placeholder="Search stories or creators…"
              />            </div>
            {visibleComics.length ? (              <div className="comic-grid">
                {visibleComics.map(c => (                  <ComicCard
                    key={c.id}
                    comic={c}
                    onOpen={() => openComic(c)}
                    onCreator={() => openCreator(c.authorId)}
                  />
                ))}
              </div>
            ) : (
              <Empty
                title="No matches yet"
                text="Try another title or creator name."
              />
            )}
          </section>
        )}

        {page === 'library' && (
          <section className="advanced-library">
            <div className="library-heading-row"><PageHeading eyebrow="YOUR PERSONAL SHELF" title="My Library" subtitle="Your saved stories, reading progress, downloads and personal collections." /><button className="outline-btn" onClick={()=>void refreshLibraryData()} disabled={libraryRefreshing}>{libraryRefreshing?'Refreshing…':<><RefreshCw size={15}/> Refresh Library</>}</button></div>
            <div className="library-overview">
              <div><b>{saved.length}</b><span>Saved stories</span></div>
              <div><b>{downloadedIds.length}</b><span>Offline downloads</span></div>
              <div><b>{readingLists.length}</b><span>Collections</span></div>
            </div>
            <div className="tabs library-tabs">
              {(['Saved','Reading','Downloads','Collections'] as const).map(tab=><button key={tab} className={libraryTab===tab?'active':''} onClick={()=>setLibraryTab(tab)}>{tab}</button>)}
            </div>
            {libraryTab==='Saved' && (saved.length ? <div className="comic-grid">{comics.filter(c=>saved.includes(c.id)).map(c=><div className="library-story-card" key={c.id}><ComicCard comic={c} onOpen={()=>openComic(c)} onCreator={()=>openCreator(c.authorId)}/><button className="outline-btn" disabled={downloadingId===c.id} onClick={()=>downloadStory(c)}>{downloadingId===c.id?(downloadProgress?.id===c.id&&downloadProgress.total>0?'Saving images '+downloadProgress.done+'/'+downloadProgress.total+'…':'Preparing download…'):offlineStories.some(item=>item.comic.id===c.id&&item.content.panels.every(panel=>Boolean(panel.blob))&&(!item.comic.cover||Boolean(item.coverBlob)))?<><Check size={15}/> Downloaded</>:<><Download size={15}/> {downloadedIds.includes(c.id)?'Update offline copy':'Download for offline'}</>}</button><button className="outline-btn" onClick={()=>removeSavedStory(c.id)}>Remove from saved</button></div>)}{saved.filter(id=>!comics.some(c=>c.id===id)).map(id=><div className="library-story-card" key={id} style={{padding:16,border:'1px solid var(--line)',borderRadius:14,background:'var(--card)',display:'grid',gap:10}}><b>Saved story unavailable</b><small style={{color:'var(--muted)',lineHeight:1.5}}>This story is no longer in the current catalogue. If you downloaded it, find it in Downloads.</small><button className="outline-btn" onClick={()=>removeSavedStory(id)}>Remove from saved</button></div>)}</div> : <Empty title="Your shelf is empty" text="Save a published novel or comic from its story page and it will appear here." />)}
            {libraryTab==='Reading' && (continueReading?.comic ? <button className="continue-reading-card library-continue-card" onClick={()=>openComic(continueReading.comic)}><span className="eyebrow">CONTINUE READING</span><b>{continueReading.comic.title}</b><small>{continueReading.progress?.chapterNumber?'Chapter '+continueReading.progress.chapterNumber:'Your last reading position'}</small><span className="continue-reading-action">Continue where you stopped →</span></button> : <Empty title="Nothing in progress yet" text="When you start reading a story, your latest reading position will appear here." />)}
            {libraryTab==='Downloads' && (offlineStories.length ? <div className="comic-grid">{offlineStories.map(item=><div className="library-story-card" key={item.comic.id}><ComicCard comic={{...item.comic,cover:offlineCoverUrls[item.comic.id]||item.comic.cover}} onOpen={()=>openComic(item.comic)} onCreator={()=>openCreator(item.comic.authorId)}/>{item.content.panels.every(panel=>Boolean(panel.blob))&&(!item.comic.cover||Boolean(item.coverBlob))?<span className="downloaded-btn"><Check size={15}/> Available offline</span>:<span className="notice-card">Needs an updated offline copy</span>}<small className="offline-saved-at">Saved {new Date(item.savedAt).toLocaleDateString()}</small><button className="outline-btn" onClick={()=>removeOfflineDownload(item.comic.id)}>Remove download</button></div>)}</div> : <Empty title="No offline downloads yet" text="Download a story from your saved shelf to read it without an internet connection." />)}
            {libraryTab==='Collections' && (user ? <><div className="library-collection-header"><p>Organise your favourite stories into personal shelves.</p><button className="gold-btn" onClick={()=>navigate('readingLists')}>Manage collections <Plus size={15}/></button></div>{readingLists.length ? <div className="library-collections">{readingLists.map(list=><button className="library-collection-card" key={list.id} onClick={()=>navigate('readingLists')}><span className="collection-icon"><Library size={20}/></span><span><b>{list.title}</b><small>{(list.stories||[]).length} stories · Personal collection</small></span><span className="chevron">›</span></button>)}</div> : <Empty title="Create your first collection" text="Make collections for fantasy favourites, stories to read later, or any theme you like." />}</> : <SignInPanel onSignIn={signIn}/>)}
          </section>
        )}

        {page === 'readingLists' && (
          <section><BackButton onClick={()=>navigate('profile')}/><PageHeading eyebrow="YOUR COLLECTIONS" title="Reading lists" subtitle="Make collections for stories you want to read."/>
            {!user?<SignInPanel onSignIn={signIn}/>:<><form className="form-card" onSubmit={async event=>{event.preventDefault();try{const result=await api.post('/api/reading-lists',{title:newReadingListTitle});setReadingLists(items=>[...items,result.data]);setNewReadingListTitle('');notify('Reading list created.');}catch(error){notify(error instanceof Error?error.message:'Reading list could not be created.');}}}><label>New list name<input value={newReadingListTitle} onChange={event=>setNewReadingListTitle(event.target.value)} placeholder="Fantasy favourites" maxLength={40}/></label><button className="gold-btn" disabled={newReadingListTitle.trim().length<2}>Create list <Plus size={16}/></button></form>
            {readingLists.map(list=><article className="bookmark-card" key={list.id}><div className="section-title"><h2>{list.title}</h2><button className="outline-btn" onClick={async()=>{if(!window.confirm('Delete this reading list?'))return;try{await api.delete('/api/reading-lists/'+encodeURIComponent(list.id));setReadingLists(items=>items.filter(item=>item.id!==list.id));}catch(error){notify(error instanceof Error?error.message:'List could not be deleted.');}}}>Delete list</button></div><div className="comic-grid">{(list.stories||[]).map((id:string)=>{const story=comics.find(item=>item.id===id);return story?<div className="library-story-card" key={id}><ComicCard comic={story} onOpen={()=>openComic(story)} onCreator={()=>openCreator(story.authorId)}/><button className="outline-btn" onClick={async()=>{try{await api.delete('/api/reading-lists/'+encodeURIComponent(list.id)+'/items/'+encodeURIComponent(id));setReadingLists(items=>items.map(item=>item.id===list.id?{...item,stories:item.stories.filter((storyId:string)=>storyId!==id)}:item));}catch(error){notify(error instanceof Error?error.message:'Story could not be removed.');}}}>Remove</button></div>:null;})}</div>{!list.stories?.length&&<p className="muted">No stories in this list yet. Add one from its story page.</p>}</article>)}
            {!readingLists.length&&<Empty title="No reading lists yet" text="Create a collection above, then add stories from their details pages."/>}</>}
          </section>
        )}

        {page === 'bookmarks' && (
          <section>
            <BackButton onClick={() => navigate('profile')} />
            <PageHeading eyebrow="YOUR READING NOTES" title="Bookmarks" subtitle="Return to paragraphs you saved while reading." />
            {!user ? <SignInPanel onSignIn={signIn} /> : bookmarks.length ? <div className="bookmark-list">{bookmarks.map(item => {
              const story = comics.find(comic => comic.id === item.comicId);
              return <article className="bookmark-card" key={item.id}>
                <span className="eyebrow">{story?.title || 'Saved story'} · Chapter {item.chapterNumber}</span>
                <p>{item.anchorText || 'Saved paragraph'}</p>
                <div className="bookmark-actions"><button className="gold-btn" onClick={() => story ? openComic(story) : notify('This story is no longer available.')}>Open story</button><button className="outline-btn" onClick={async () => { try { await api.delete('/api/bookmarks/' + encodeURIComponent(item.id)); setBookmarks(current => current.filter(saved => saved.id !== item.id)); notify('Bookmark removed.'); } catch (error) { notify(error instanceof Error ? error.message : 'Bookmark could not be removed.'); } }}>Remove</button></div>
              </article>;
            })}</div> : <Empty title="No bookmarks yet" text="While reading a novella, tap Bookmark under any paragraph to save it here." />}
          </section>
        )}

        {page === 'profile' && (
          <section>
            <PageHeading
              eyebrow="YOUR PHANTOM SPACE"
              title="Profile"
              subtitle="Your reading identity and creator tools."
            />
            {!user ? (
              <SignInPanel onSignIn={signIn} />
            ) : (
              <>
                <div className="profile-card">
                  <div className={`profile-avatar frame-${profile?.avatarFrame || 'gold'}`}>
                    {profile?.avatarUrl ? <img src={profile.avatarUrl} alt="Profile"/> : (profile?.displayName || user.name || 'P').slice(0,1).toUpperCase()}
                  </div>
                  <div className="profile-main">
                    <h2>{profile?.displayName || user.name || 'Reader'}</h2>
                    <span>@{profile?.handle || 'reader'}</span>
                    <small>{user.email}</small>
                    {isOwner && (
                      <span className="owner-pill">
                        <ShieldCheck size={13} /> OWNER · UNLIMITED PRIVILEGES
                      </span>
                    )}
                  </div>
                  <button
                    className="outline-btn"
                    onClick={() => { setEditName(profile?.displayName || user.name || ''); setAvatarFrame(profile?.avatarFrame || 'gold'); setAvatarPreview(profile?.avatarUrl || ''); setAvatarData(''); setEditProfileOpen(true); }}
                  >
                    Edit profile
                  </button>
                </div>
                <div className="stats-grid">
                  <Stat value={isOwner ? '∞' : (profile?.booksRead ?? 0)} label="Books read" />
                  <Stat value={isOwner ? '∞' : (profile?.chaptersRead ?? 0)} label="Chapters" />
                  <Stat value={isOwner ? '∞' : (profile?.following ?? 0)} label="Following" />
                  <Stat value={isOwner ? '∞' : (profile?.followers ?? 0)} label="Followers" />
                </div>
                <div className="reward-panel">
                  <div className="reward-head"><div><span className="eyebrow">WELCOME GIFT</span><h3>Your Phantom rewards</h3></div><span className="reward-chip">{isOwner ? '∞' : rewards.coins} coins</span></div>
                  <div className="reward-grid"><div><b>{isOwner ? '∞' : rewards.votes}</b><span>Free votes</span></div><div><b>{isOwner ? '∞' : rewards.chapterVouchers}</b><span>Chapter voucher</span></div><div><b>{isOwner ? '∞' : '5'}</b><span>Daily coins</span></div></div>
                  <p>New readers receive 5 coins, 5 votes and 1 chapter voucher. The welcome gift expires after 7 days. Daily rewards are 5 coins and 5 votes every 24 hours.</p>
                  {!isOwner && <button className="gold-btn" onClick={claimDailyReward} disabled={dailyClaimBusy}>{dailyClaimBusy ? 'Claiming…' : 'Claim daily reward'} <Sparkles size={16}/></button>}
                </div>
                <div className="profile-links">
                  <ProfileLink
                    icon={<Library />}
                    title="Bookmarks"
                    desc="Saved paragraphs from your reading"
                    onClick={() => navigate('bookmarks')}
                  />
                  <ProfileLink icon={<Library/>} title="Reading lists" desc="Organise stories into your own collections" onClick={()=>navigate('readingLists')}/>
                  <ProfileLink
                    icon={<ShieldCheck />}
                    title="Reader Rights & Guidelines"
                    desc="Review the rules for reading and using Phantom Novels"
                    onClick={() => setAgreementKind('reader')}
                  />
                  <ProfileLink
                    icon={<BookOpen />}
                    title="Author Rights & Guidelines"
                    desc="Review the rules for publishing stories"
                    onClick={() => setAgreementKind('author')}
                  />
                  <ProfileLink
                    icon={<BookOpen />}
                    title="Be a Writer"
                    desc="Your comics, submissions and drafts"
                    onClick={() => navigate('writer')}
                  />
                  <ProfileLink
                    icon={<Sparkles />}
                    title="Achievements"
                    desc="Your reading milestones"
                    onClick={() => navigate('achievements')}
                  />
                  <ProfileLink
                    icon={<Compass />}
                    title="Missions"
                    desc="Daily activities and progress"
                    onClick={() => navigate('missions')}
                  />
                  <ProfileLink
                    icon={<Crown />}
                    title="Privilege VIP"
                    desc="Membership benefits and subscription"
                    onClick={() => navigate('privileges')}
                  />
                  <ProfileLink
                    icon={<Bell />}
                    title="Inbox & Notifications"
                    desc="Updates and review decisions"
                    onClick={() => navigate('inbox')}
                  />
                  <ProfileLink
                    icon={theme === 'dark' ? <Sun /> : <Moon />}
                    title="Appearance"
                    desc="Switch between light and dark"
                    onClick={() => navigate('appearance')}
                  />
                  {isOwner && (
                    <ProfileLink
                      icon={<ShieldCheck />}
                      title="Admin Dashboard"
                      desc="Review comics and manage the platform"
                      onClick={openAdminGate}
                    />
                  )}
                </div>
                <button className="outline-btn signout" onClick={signOut}>
                  Sign out
                </button>
              </>
            )}
          </section>
        )}

        {page === 'writer' && (
          <section>
            <BackButton onClick={() => navigate('profile')} />
            <PageHeading eyebrow="MY BOOKSHELF" title="My stories" subtitle="Open a story to manage its chapters, panels, cover and details." />
            {!user ? (
              <SignInPanel onSignIn={signIn} />
            ) : (
              <>
                <div className="section-title"><h2>Your books</h2><span className="muted">{myStories.length} total</span></div>
                {myStories.length ? <div className="comic-grid">{myStories.map(story=><button type="button" className="creator-book-card" key={story.id} onClick={()=>{setManagedStory(story);navigate('writerManage');}}>
                  {story.cover ? <img src={story.cover} alt="" /> : <div className="creator-book-placeholder"><BookOpen size={30}/></div>}
                  <span><b>{story.title}</b><small>{story.storyType==='novel'?'Novella':'Comic'} · {story.status}</small><small>{story.chapterCount||story.panelCount||0} {story.storyType==='novel'?'chapters':'panels'}</small></span>
                </button>)}</div> : <Empty title="Your bookshelf is empty" text="Stories you create will appear here so you can manage them anytime."/>}
                <div className="writer-invite"><div><span className="eyebrow">START SOMETHING NEW</span><h2>Create another story</h2><p>Start a completely separate comic or novella. Your existing books will remain saved.</p></div><button className="gold-btn" onClick={()=>{setWriterTitle('');setWriterSynopsis('');setWriterTags('');setSubmissionProgress('');setWriterPanels([]);setWriterChapters([{title:'Chapter 1',content:''}]);setWriterCoverData('');setWriterCoverPreview('');navigate('writerCreate');}}>Create new story <Plus size={17}/></button></div>
              </>
            )}
          </section>
        )}
        {page === 'writerCreate' && (
          <section>
            <BackButton onClick={() => navigate('writer')} />
            <PageHeading eyebrow="NEW PROJECT" title="Create a new story" subtitle="Start a new comic or novella. Your other stories stay on your bookshelf." />
            {!user ? (
              <SignInPanel onSignIn={signIn} />
            ) : (
              <>
                <form className="form-card" onSubmit={createComic}>
                  <h2><Plus size={20} /> Submit a story</h2>
                  <p className="muted">Choose a novel or comic. Nothing becomes public until the owner approves it.</p>
                  <label>Story type
                    <select value={writerStoryType} onChange={e => setWriterStoryType(e.target.value as 'comic'|'novel')}><option value="comic">Comic</option><option value="novel">Novella</option></select>
                  </label>
                  <label>{writerStoryType === 'comic' ? 'Comic title' : 'Novella title'}
                    <input value={writerTitle} onChange={e => setWriterTitle(e.target.value)} placeholder="Enter story title" required maxLength={120}/>
                    <small className="muted">{writerTitle.length}/120 characters</small>
                  </label>
                  <label>Book cover (optional)
                    <input type="file" accept="image/jpeg,image/png,image/webp" onChange={e => {
                      const file=e.target.files?.[0]; if(!file)return;
                      if(file.size>5*1024*1024 || !['image/png','image/jpeg','image/webp'].includes(file.type)){notify('Choose a JPG, PNG or WebP cover no larger than 5 MB.');e.target.value='';return;}
                      const reader=new FileReader();reader.onload=()=>{const result=String(reader.result||'');setWriterCoverData(result.split(',')[1]||'');setWriterCoverType(file.type);setWriterCoverPreview(result);};reader.readAsDataURL(file);
                    }} />
                    <small className="muted">Upload a JPG, PNG or WebP cover up to 5 MB.</small>
                  </label>
                  {writerCoverPreview && <div style={{display:'flex',alignItems:'center',gap:12,margin:'4px 0 14px'}}><img src={writerCoverPreview} alt="Book cover preview" style={{width:104,height:142,objectFit:'cover',borderRadius:10,border:'1px solid var(--line)'}}/><button type="button" className="outline-btn" onClick={()=>{setWriterCoverData('');setWriterCoverPreview('');}}>Remove cover</button></div>}
                  {writerStoryType === 'comic' ? (
                    <div className="writer-content-upload">
                      <label>Comic panels (45–50 required)
                        <input type="file" accept="image/*" multiple onChange={e=>{const files=Array.from(e.target.files||[]);if(files.length<45||files.length>50){notify('Select between 45 and 50 panel images.');e.target.value='';return;}if(files.some(file=>file.size>1024*1024||!['image/png','image/jpeg','image/webp'].includes(file.type))){notify('Each panel must be JPG, PNG or WebP and no larger than 1 MB.');e.target.value='';return;}setWriterPanels(files);}}/>
                        <small className="muted">Select 45 minimum and 50 maximum. Panels display in order.</small>
                      </label>
                      <div className="upload-count">{writerPanels.length ? writerPanels.length+' of 50 panels selected' : 'No panels selected yet'}</div>
                    </div>
                  ) : (
                    <div className="writer-content-upload">
                      <div className="section-title"><h3>Novella chapters</h3><button type="button" className="outline-btn" onClick={()=>setWriterChapters(items=>[...items,{title:'Chapter '+(items.length+1),content:''}])}><Plus size={15}/> Add chapter</button></div>
                      {writerChapters.map((chapter,index)=><div className="chapter-editor" key={index}>
                        <label>Chapter {index+1} title<input value={chapter.title} onChange={e=>setWriterChapters(items=>items.map((item,i)=>i===index?{...item,title:e.target.value}:item))} required maxLength={120}/><small className="muted">{chapter.title.length}/120 characters</small></label>
                        <label>Chapter text<textarea value={chapter.content} onChange={e=>setWriterChapters(items=>items.map((item,i)=>i===index?{...item,content:e.target.value}:item))} rows={7} maxLength={50000} required/><small className="muted">{chapter.content.length.toLocaleString()} characters</small></label>
                        {writerChapters.length>1&&<button type="button" className="outline-btn" onClick={()=>setWriterChapters(items=>items.filter((_item,i)=>i!==index))}>Remove chapter</button>}
                      </div>)}
                    </div>
                  )}
                  <div className="writer-genre-field"><strong>Genres</strong><small>Select up to 3 genres that best describe your story.</small><div className="writer-genre-options">{genres.map(g=><button type="button" key={g} className={writerGenre.includes(g)?'selected':''} aria-pressed={writerGenre.includes(g)} onClick={()=>setWriterGenre(current=>current.includes(g)?current.filter(item=>item!==g):current.length>=3?current:[...current,g])}>{writerGenre.includes(g)&&<Check size={13}/>} {g}</button>)}</div><small>{writerGenre.length}/3 selected</small></div>
                  <label>Story tags (optional)<input value={writerTags} onChange={e=>setWriterTags(e.target.value)} placeholder="magic, adventure, school life" maxLength={240}/><small className="muted">Separate tags with commas. Add up to 10 tags. {writerTags.length}/240 characters.</small></label>
                  <div className="writer-genre-field"><strong>Content warnings (optional)</strong><small>Help readers know about potentially sensitive themes.</small><div className="writer-genre-options">{['Violence','Strong language','Mature themes','Scary scenes'].map(item=><button type="button" key={item} className={contentWarnings.includes(item)?'selected':''} onClick={()=>setContentWarnings(current=>current.includes(item)?current.filter(value=>value!==item):[...current,item])}>{contentWarnings.includes(item)&&<Check size={13}/>} {item}</button>)}</div></div>
                  <label>Synopsis<textarea value={writerSynopsis} onChange={e=>setWriterSynopsis(e.target.value)} rows={4} placeholder="Introduce the story…" required/><small className="muted">{writerSynopsis.length.toLocaleString()} characters</small></label>
                  <label>Optional scheduled publication time<input type="datetime-local" value={scheduleAt} min={new Date(Date.now()+5*60*1000).toISOString().slice(0,16)} max={new Date(Date.now()+365*24*60*60*1000).toISOString().slice(0,16)} onChange={e=>setScheduleAt(e.target.value)}/><small className="muted">Your story still needs owner approval.</small></label>
                  <button className="gold-btn" disabled={busy || writerGenre.length===0}>{busy?'Submitting…':'Submit for review'} <Upload size={16}/></button>
                  {submissionProgress && <div className="notice-card" role="status"><ShieldCheck size={18}/><span>{submissionProgress}</span></div>}
                </form>
                <div className="notice-card"><ShieldCheck size={18}/><span>Submission status is visible to you. Your existing books remain on your bookshelf.</span></div>
              </>
            )}
          </section>
        )}
        {/* Removed obsolete duplicate writer form; the dedicated writerCreate page above is the only creation form. */}
        {/*
                  <label>Story type
                    <select value={writerStoryType} onChange={e => setWriterStoryType(e.target.value as 'comic'|'novel')}><option value="comic">Comic</option><option value="novel">Novel</option></select>
                  </label>
                  <label>
                    {writerStoryType === 'comic' ? 'Comic title' : 'Novel title'}
                    <input
                      value={writerTitle}
                      onChange={e => setWriterTitle(e.target.value)}
                      placeholder={writerStoryType === 'comic' ? 'Enter comic title' : 'Enter novel title'}
                      required
                    />
                  </label>
                  <label>
                    Book cover (optional)
                    <input
                      type="file"
                      accept="image/*"
                      onChange={e => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        if (file.size > 2 * 1024 * 1024) {
                          notify('Choose a cover image under 2 MB.');
                          e.target.value = '';
                          return;
                        }
                        if (!['image/png', 'image/jpeg', 'image/webp'].includes(file.type)) {
                          notify('Choose a JPG, PNG or WebP cover image.');
                          e.target.value = '';
                          return;
                        }
                        const reader = new FileReader();
                        reader.onload = () => {
                          const result = String(reader.result || '');
                          setWriterCoverData(result.split(',')[1] || '');
                          setWriterCoverType(file.type);
                          setWriterCoverPreview(result);
                        };
                        reader.readAsDataURL(file);
                      }}
                    />
                    <small className="muted">Upload a JPG, PNG or WebP image up to 2 MB. This cover will appear with your story.</small>
                  </label>
                  {writerCoverPreview && (
                    <div style={{display:'flex',alignItems:'center',gap:'12px',margin:'4px 0 14px'}}>
                      <img src={writerCoverPreview} alt="Book cover preview" style={{width:'104px',height:'142px',objectFit:'cover',borderRadius:'10px',border:'1px solid var(--line)'}} />
                      <button type="button" className="outline-btn" onClick={() => {setWriterCoverData('');setWriterCoverPreview('');}}>Remove cover</button>
                    </div>
                  )}
                  {writerStoryType === 'comic' ? (
                    <div className="writer-content-upload">
                      <label>Comic panels (45–50 required)
                        <input type="file" accept="image/*" multiple onChange={e => {
                          const files = Array.from(e.target.files || []);
                          if (files.length < 45 || files.length > 50) { notify('Select between 45 and 50 panel images.'); e.target.value = ''; return; }
                          if (files.some(file => file.size > 1024 * 1024 || !['image/png','image/jpeg','image/webp'].includes(file.type))) { notify('Each panel must be JPG, PNG or WebP and no larger than 1 MB.'); e.target.value = ''; return; }
                          setWriterPanels(files);
                        }} />
                        <small className="muted">Select all panels for this episode together. Upload 45 minimum and 50 maximum. Panels will be shown in story order.</small>
                      </label>
                      <div className="upload-count">{writerPanels.length ? `${writerPanels.length} of 50 panels selected` : 'No panels selected yet'}</div>
                    </div>
                  ) : (
                    <div className="writer-content-upload">
                      <div className="section-title"><h3>Novella chapters</h3><button type="button" className="outline-btn" onClick={() => setWriterChapters(items => [...items,{title:`Chapter ${items.length+1}`,content:''}])}><Plus size={15}/> Add chapter</button></div>
                      {writerChapters.map((chapter,index) => (
                        <div className="chapter-editor" key={index}>
                          <label>Chapter {index+1} title
                            <input value={chapter.title} onChange={e => setWriterChapters(items => items.map((item,i) => i === index ? {...item,title:e.target.value} : item))} placeholder={`Chapter ${index+1}`} maxLength={120} required />
                            <small className="muted">{chapter.title.length}/120 characters</small>
                          </label>
                          <label>Chapter text
                            <textarea value={chapter.content} onChange={e => setWriterChapters(items => items.map((item,i) => i === index ? {...item,content:e.target.value} : item))} rows={7} placeholder="Write your chapter here…" required />
                          </label>
                          {writerChapters.length > 1 && <button type="button" className="outline-btn" onClick={() => setWriterChapters(items => items.filter((_item,i) => i !== index))}>Remove chapter</button>}
                        </div>
                      ))}
                    </div>
                  )}
                  <label>
                    Genre
                    <select
                      value={writerGenre}
                      onChange={e => setWriterGenre(e.target.value)}
                    >
                      {genres.map(g => (
                        <option key={g}>{g}</option>
                      ))}
                    </select>
                  </label>
                  <label>
                    Story tags (optional)
                    <input
                      value={writerTags}
                      onChange={e => setWriterTags(e.target.value)}
                      placeholder="e.g. enemies to lovers, magic, school life"
                      maxLength={240}
                    />
                    <small className="muted">Separate tags with commas. Add up to 10 tags to help readers find your story.</small>
                  </label>
                  <label>
                    Synopsis
                    <textarea
                      value={writerSynopsis}
                      onChange={e => setWriterSynopsis(e.target.value)}
                      rows={4}
                      placeholder="Introduce the story…"
                      required
                    />
                  </label>
                  <label>Optional scheduled publication time
                    <input type="datetime-local" value={scheduleAt} min={new Date(Date.now()+5*60*1000).toISOString().slice(0,16)} onChange={e => setScheduleAt(e.target.value)} />
                    <small className="muted">Your story still needs owner approval. If approved early, it will publish automatically at this time. Leave blank to publish as soon as it is approved.</small>
                  </label>
                  <button className="gold-btn" disabled={busy}>
                    {busy ? 'Submitting…' : 'Submit for review'}{' '}
                    <Upload size={16} />
                  </button>
                </form>
                <div className="notice-card">
                  <ShieldCheck size={18} />
                  <span>
                    Submission status is visible to you. Published comics stay
                    unchanged until a new owner decision is made.
                  </span>
                </div>
              </>
            )}
          </section>
        )}

        */}
        {page === 'writerManage' && managedStory && (
          <section className="writer-book-page">
            <BackButton onClick={()=>navigate('writer')}/>
            <div className="writer-book-heading"><div><PageHeading eyebrow="MY BOOKSHELF" title={managedStory.title} subtitle={`${managedStory.storyType==='novel'?'Novella':'Comic'} · ${managedStory.status}`}/></div><button className="gold-btn" onClick={()=>managedStory.storyType==='novel'?openChapterEditor():document.getElementById('episode-upload')?.scrollIntoView({behavior:'smooth'})}>{managedStory.storyType==='novel'?'Create chapter':'Add episode'}</button></div>
            <div className="writer-analytics-panel"><span className="eyebrow">STORY PERFORMANCE</span><div className="stats-grid"><Stat value={writerAnalytics?.views??'—'} label="Views"/><Stat value={writerAnalytics?.readers??'—'} label="Readers"/><Stat value={writerAnalytics?.reviewCount??'—'} label="Reviews"/><Stat value={writerAnalytics?.averageRating?writerAnalytics.averageRating.toFixed(1)+'/5':'—'} label="Rating"/></div><small className="muted">Reader activity and ratings update as your story is read and reviewed.</small></div>
            <div className="writer-tabs">{(['Drafts','Published','Scheduled','Trash Bin','Info Settings'] as const).map(tab=><button key={tab} className={manageTab===tab?'active':''} onClick={()=>setManageTab(tab)}>{tab}{tab!=='Info Settings'&&managedStory.storyType==='novel'&&<small className="writer-tab-count">{storyContent.chapters.filter(ch=>tab==='Drafts'?(ch.status||'draft')==='draft':tab==='Published'?ch.status==='published':tab==='Scheduled'?ch.status==='scheduled':ch.status==='trashed').length}</small>}</button>)}</div>
            {manageTab==='Info Settings' ? <div className="form-card writer-settings-card"><h2>Info Settings</h2><form onSubmit={saveManagedStory}><label>Book title<input value={manageTitle} onChange={e=>setManageTitle(e.target.value)} required maxLength={120}/><small className="muted">{manageTitle.length}/120 characters</small></label><label>Synopsis<textarea value={manageSynopsis} onChange={e=>setManageSynopsis(e.target.value)} rows={4} required/><small className="muted">{manageSynopsis.length.toLocaleString()} characters</small></label><div className="writer-genre-field"><strong>Genres</strong><small>Select up to 3 genres that best describe this story.</small><div className="writer-genre-options">{genres.map(g=><button type="button" key={g} className={manageGenre.includes(g)?'selected':''} aria-pressed={manageGenre.includes(g)} onClick={()=>setManageGenre(current=>current.includes(g)?current.filter(item=>item!==g):current.length>=3?current:[...current,g])}>{manageGenre.includes(g)&&<Check size={13}/>} {g}</button>)}</div><small>{manageGenre.length}/3 selected</small></div><label>Tags<input value={manageTags} onChange={e=>setManageTags(e.target.value)} placeholder="magic, adventure, friendship" maxLength={240}/><small className="muted">{manageTags.length}/240 characters · {manageTags.split(',').map(tag=>tag.trim()).filter(Boolean).length}/10 tags · Separate tags with commas.</small></label><div className="writer-genre-field"><strong>Content warnings</strong><small>Readers will see these before opening the story.</small><div className="writer-genre-options">{['Violence','Strong language','Mature themes','Scary scenes'].map(item=><button type="button" key={item} className={manageContentWarnings.includes(item)?'selected':''} onClick={()=>setManageContentWarnings(current=>current.includes(item)?current.filter(value=>value!==item):[...current,item])}>{manageContentWarnings.includes(item)&&<Check size={13}/>} {item}</button>)}</div></div><label>Change book cover<input type="file" accept="image/jpeg,image/png,image/webp" onChange={e=>{const file=e.target.files?.[0];if(!file)return;if(file.size>5*1024*1024||!['image/jpeg','image/png','image/webp'].includes(file.type)){notify('Choose a JPG, PNG or WebP cover no larger than 5 MB.');e.target.value='';return;}const reader=new FileReader();reader.onload=()=>{const data=String(reader.result||'');setManageCoverData(data.split(',')[1]||'');setManageCoverType(file.type);setManageCoverPreview(data);};reader.readAsDataURL(file);}}/><small className="muted">Upload a JPG, PNG or WebP cover up to 5 MB.</small></label>{manageCoverPreview&&<img src={manageCoverPreview} alt="Cover preview" className="manage-cover-preview"/>}<button className="gold-btn" disabled={busy}>{busy?'Saving…':'Save settings'}</button></form></div> : managedStory.storyType==='novel' ? <>{(() => { const matchesTab=(ch:StoryContent['chapters'][number])=>manageTab==='Drafts'?(ch.status||'draft')==='draft':manageTab==='Published'?ch.status==='published':manageTab==='Scheduled'?ch.status==='scheduled':ch.status==='trashed'; const filtered=storyContent.chapters.filter(ch=>matchesTab(ch)&&(!chapterListSearch.trim()||(ch.title+' '+ch.content).toLowerCase().includes(chapterListSearch.trim().toLowerCase()))); const ordered=[...filtered].sort((a,b)=>chapterListSort==='title'?a.title.localeCompare(b.title):chapterListSort==='oldest'?(a.chapterNumber||0)-(b.chapterNumber||0):(b.chapterNumber||0)-(a.chapterNumber||0)); return <><div className="writer-chapter-toolbar"><span>{filtered.length} of {storyContent.chapters.filter(matchesTab).length} chapters</span><div className="writer-chapter-toolbar-actions"><button className="outline-btn" disabled={busy} onClick={refreshManagedStoryContent}>↻ Refresh</button>{manageTab!=='Trash Bin'&&<button className="gold-btn" onClick={()=>openChapterEditor()}>Create chapter <Plus size={16}/></button>}</div></div><div className="writer-chapter-filters"><label><Search size={16}/><input value={chapterListSearch} onChange={event=>setChapterListSearch(event.target.value)} placeholder="Search chapter titles or text…"/></label><select aria-label="Sort chapters" value={chapterListSort} onChange={event=>setChapterListSort(event.target.value as 'newest'|'oldest'|'title')}><option value="newest">Newest first</option><option value="oldest">Oldest first</option><option value="title">Title A–Z</option></select></div><div className="writer-chapter-list">{ordered.map(ch=><button className="writer-chapter-row" key={ch.id} onClick={()=>openChapterEditor(ch)}><span><b>{ch.title}</b><small>{ch.content.trim().split(/\\s+/).filter(Boolean).length} Words · {ch.status||'draft'}{ch.scheduleAt?' · Publishes '+new Date(ch.scheduleAt).toLocaleString():''}</small></span><span>Ch.{ch.chapterNumber||'—'}　›</span></button>)}{!filtered.length&&<Empty title={chapterListSearch.trim()?'No matching chapters':`No ${manageTab.toLowerCase()} chapters yet`} text={chapterListSearch.trim()?'Try another search term.':manageTab==='Trash Bin'?'Trash and restore actions are not available yet. Your chapters have not been deleted.':'Create a chapter to start writing.'}/>}</div></>; })()}</> : <div className="form-card" id="episode-upload"><h2>Comic episodes</h2><div className="comic-panel-reader">{storyContent.panels.map(panel=><img key={panel.id} src={panel.url} alt={'Panel '+panel.panelNumber}/>)}</div><form onSubmit={addManagedContent}><h3>Add next episode (45–50 panels)</h3><input type="file" accept="image/*" multiple onChange={e=>setManagePanels(Array.from(e.target.files||[]))}/><small className="muted">{managePanels.length} panels selected</small><button className="gold-btn" disabled={busy}>{busy?'Adding…':'Add episode panels'}</button></form></div>}
          </section>
        )}
        {page === 'writerChapter' && managedStory && managedStory.storyType==='novel' && (
          <section className="chapter-editor-page"><header className="chapter-editor-header"><button className="outline-btn" onClick={()=>navigate('writerManage')}><ArrowLeft size={19}/></button><strong>{chapterText.trim().split(/\\s+/).filter(Boolean).length.toLocaleString()} Words</strong><span className="chapter-autosave-status">{chapterCloudStatus || (chapterEditingId && chapterOriginalStatus !== 'draft' ? 'Device autosave only · save changes manually' : chapterDraftSavedAt ? "Saved on this device" : "Autosaving…")}</span><button className="gold-btn" onClick={()=>setChapterPreview(true)}>Next</button></header>{chapterPreview ? <div className="chapter-editor-preview"><h1>{chapterTitle}</h1><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{chapterText}</p>{chapterThoughts&&<aside><b>Author's Thoughts</b><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{chapterThoughts}</p></aside>}<button className="outline-btn" onClick={()=>setChapterPreview(false)}>Back to edit</button><button className="gold-btn" disabled={busy} onClick={()=>saveChapter('draft')} >{chapterEditingId && chapterOriginalStatus !== 'draft' ? 'Move to Drafts' : 'Save Draft'}</button><button className="gold-btn" disabled={busy} onClick={()=>saveChapter('published')}>Publish chapter</button></div>  : <div className="chapter-editor-sheet">{chapterEditingId && chapterOriginalStatus !== 'draft' && <div className="notice-card"><ShieldCheck size={18}/><span>This chapter is currently {chapterOriginalStatus}. Your edits are saved on this device only until you choose an action below. “Move to Drafts” changes its status back to a draft.</span></div>}<input className="chapter-title-input" value={chapterTitle} onChange={e=>setChapterTitle(e.target.value)} placeholder="Chapter title" maxLength={120}/><div style={{textAlign:"right",fontSize:12,opacity:.7,marginTop:-8,marginBottom:10}}>{chapterTitle.length}/120 characters</div><textarea className="chapter-writing-area" value={chapterText} onChange={e=>setChapterText(e.target.value)} placeholder="Start writing your chapter..." maxLength={50000}/><details className="author-thoughts-box"><summary><span>✎</span> Add Author's Thoughts　›</summary><textarea value={chapterThoughts} onChange={e=>setChapterThoughts(e.target.value)} placeholder="Share a note with your readers..." rows={4} maxLength={5000}/><div style={{textAlign:"right",fontSize:12,opacity:.7}}>{chapterThoughts.length.toLocaleString()}/5,000 characters</div></details><div className="chapter-editor-bottom"><button className="outline-btn" onClick={()=>saveChapter('draft')} disabled={busy} >{chapterEditingId && chapterOriginalStatus !== 'draft' ? 'Move to Drafts' : 'Save draft'}</button><button className="gold-btn" onClick={()=>saveChapter('published')} disabled={busy||!chapterText.trim()}>Publish Now</button><span>{chapterText.length.toLocaleString()} characters</span></div><div className="chapter-schedule-box"><label>Schedule chapter publication<input type="datetime-local" value={chapterScheduleAt} min={new Date(Date.now()+5*60*1000).toISOString().slice(0,16)} max={new Date(Date.now()+365*24*60*60*1000).toISOString().slice(0,16)} onChange={event=>setChapterScheduleAt(event.target.value)}/></label><button className="gold-btn" onClick={()=>saveChapter('scheduled')} disabled={busy||!chapterScheduleAt}>Schedule chapter</button></div></div>}
        </section>
        )
        }{page === 'privileges' && (
          <section>
            <BackButton onClick={() => navigate('profile')} />
            <PageHeading
              eyebrow="PHANTOM MEMBERSHIP"
              title="Privilege VIP"
              subtitle="A clearer, richer way to enjoy Phantom Novels."
            />
            <div className="vip-card">
              <div className="vip-crown">
                <Crown size={34} />
              </div>
              <span className="eyebrow">PHANTOM VIP</span>
              <h2>More room for your stories.</h2>
              <p>
                VIP membership is designed for readers and creators who want
                additional platform privileges.
              </p>
              <ul>
                <li>
                  <Check /> VIP member profile mark
                </li>
                <li>
                  <Check /> Expanded reading and library privileges
                </li>
                <li>
                  <Check /> Audiobook narration after your 30-day free period
                </li>
                <li>
                  <Check /> Priority access to future reader features
                </li>
                <li>
                  <Check /> Creator profile recognition
                </li>
              </ul>
              <button className="gold-btn" onClick={() => setVipOpen(true)}>
                View subscription details{' '}
                <ArrowLeft className="flip" size={16} />
              </button>
              <small className="muted">
                Subscription payments are not activated yet. No charge will be
                made from this page.
              </small>
            </div>
            {vipOpen && (
              <div className="inline-panel">
                <button className="close-btn" onClick={() => setVipOpen(false)}>
                  <X size={17} />
                </button>
                <h3>VIP subscription</h3>
                <p>
                  Audiobook narration is free for your first 30 days after creating your Phantom Novels account. After that, an active subscription keeps narration available. Payment options and pricing will appear here when the payment provider is connected. Payments are not active yet, so you cannot be charged from this page.
                </p>
              </div>
            )}
          </section>
        )}

        {page === 'inbox' && (
          <section>
            <BackButton onClick={() => navigate('profile')} />
            <PageHeading
              eyebrow="YOUR UPDATES"
              title="Inbox"
              subtitle="Messages, moderation updates and account notifications."
            />
            <Empty
              title="You're all caught up"
              text="New messages and review decisions will appear here once they are sent to your account."
            />
            <button
              className="outline-btn"
              onClick={() => notify('Inbox refreshed.')}
            >
              Refresh inbox
            </button>
          </section>
        )}
        {page === 'achievements' && (
          <section>
            <BackButton onClick={() => navigate('profile')} />
            <PageHeading
              eyebrow="YOUR MILESTONES"
              title="Achievements"
              subtitle="Milestones will grow with your reading activity."
            />
            <div className="feature-list">
              <div>
                ✦ <b>First Chapter</b>
                <span>Read your first comic chapter</span>
              </div>
              <div>
                ✦ <b>Collector</b>
                <span>Save your first comic</span>
              </div>
              <div>
                ✦ <b>Creator</b>
                <span>Submit your first comic</span>
              </div>
            </div>
          </section>
        )}
        {page === 'missions' && (
          <section>
            <BackButton onClick={() => navigate('profile')} />
            <PageHeading eyebrow="DAILY PROGRESS" title="Reading Challenges" subtitle="Build a steady reading habit and watch your progress update across devices." />
            {!user ? <SignInPanel onSignIn={signIn} /> : <>
              <div className="challenge-card">
                <div className="challenge-heading"><span className="eyebrow">7-DAY READING QUEST</span><b>{challenge?.completedDays ?? 0} / 5 days</b></div>
                <h2>Read one story each day</h2>
                <p>Finish a published story and tap “Mark as read” on its story page. Your daily completion is saved to your account.</p>
                <div className="challenge-progress"><span style={{width:`${Math.min(100,((challenge?.completedDays||0)/5)*100)}%`}}/></div>
                <div className="challenge-days">{(challenge?.days||[]).map((day:any)=><div key={day.day} className={day.completed?'done':''}><b>{new Date(day.day+'T12:00:00').toLocaleDateString('en',{weekday:'short'})}</b><span>{day.completed?'✓':'·'}</span></div>)}</div>
                <div className="challenge-stats"><span><b>{challenge?.streak||0}</b> day streak</span><span><b>{challenge?.completedDays||0}</b> completed this week</span></div>
              </div>
              <div className="challenge-card push-card">
                <div><span className="eyebrow">STAY IN THE LOOP</span><h3>Push notifications</h3><p>Get alerts when scheduled stories are published and a gentle daily reading reminder.</p></div>
                {pushEnabled ? <button className="outline-btn" onClick={disablePushNotifications}>Turn off notifications</button> : <button className="gold-btn" onClick={enablePushNotifications}>Enable notifications <Bell size={16}/></button>}
              </div>
            </>}
          </section>
        )}
        {page === 'appearance' && (
          <section>
            <BackButton onClick={() => navigate('profile')} />
            <PageHeading
              eyebrow="DISPLAY SETTINGS"
              title="Appearance"
              subtitle="Choose the look you prefer."
            />
            <div className="theme-options">
              <button
                className={theme === 'dark' ? 'selected' : ''}
                onClick={() => setTheme('dark')}
              >
                <Moon /> Dark theme {theme === 'dark' && <Check />}
              </button>
              <button
                className={theme === 'light' ? 'selected' : ''}
                onClick={() => setTheme('light')}
              >
                <Sun /> Light theme {theme === 'light' && <Check />}
              </button>
            </div>
          </section>
        )}

        {page === 'comic' && selected && (
          <section>
            <BackButton onClick={() => navigate('explore')} />
            <div className="detail-card">
              <div className="cover-placeholder large-cover">
                {selected.cover ? <img src={selected.cover} alt={`${selected.title} book cover`} /> : <><BookOpen size={55} /><span>PHANTOM NOVELS</span></>}
              </div>
              <div className="detail-copy">
                <span className="eyebrow">PUBLISHED {(selected.storyType || 'comic').toUpperCase()}</span>
                <h1>{selected.title}</h1>
                <button
                  className="creator-link"
                  onClick={() => openCreator(selected.authorId)}
                >
                  by {selected.authorName}{' '}
                  <ArrowLeft className="flip" size={15} />
                </button>
                <p>{selected.synopsis}</p>
                {selected.contentWarnings?.length ? <div className="content-warning-panel"><b>Content information</b><span>{selected.contentWarnings.join(' · ')}</span></div> : null}
                {selected.tags?.length ? (
                  <div className="story-tags" aria-label="Story tags">
                    {selected.tags.map(tag => <span className="tag-pill" key={tag}>#{tag}</span>)}
                  </div>
                ) : null}
                <span className="status-pill">Available to read</span>
              </div>
            </div>
            <div className="detail-actions">
              <button className="outline-btn" onClick={completeReadingChallenge} disabled={challengeBusy}>{challengeBusy ? 'Saving…' : 'Mark as read ✓'}</button>
              <button className="gold-btn" onClick={() => navigate('chapters')}>
                {selected.storyType === 'novel' ? 'View chapters' : 'Read comic'} <BookOpen size={16} />
              </button>
              <button className="outline-btn" disabled={saved.includes(selected.id)} onClick={()=>addToLibrary(selected)}>{saved.includes(selected.id)?'In Library':<>Add to Library <Heart size={16}/></>}</button>
              <button className="outline-btn" onClick={async()=>{if(!user){signIn();return;}try{const result=await api.get('/api/reading-lists');setReadingLists(result.data.items||[]);setAddingToList('choose');}catch(error){notify(error instanceof Error?error.message:'Could not load your lists.');}}}>Add to reading list</button>
              <button className="gold-btn" disabled={downloadingId===selected.id} onClick={()=>downloadStory(selected)}>{downloadingId===selected.id?'Saving images…':offlineStories.some(item=>item.comic.id===selected.id&&item.content.panels.every(panel=>Boolean(panel.blob))&&(!item.comic.cover||Boolean(item.coverBlob)))?<><Check size={16}/> Downloaded</>:<><Download size={16}/> {downloadedIds.includes(selected.id)?'Update offline copy':'Download'}</>}</button>
            </div>
            {addingToList==='choose'&&<div className="form-card"><h3>Add this story to a list</h3>{readingLists.map(list=><button className="outline-btn" key={list.id} onClick={async()=>{try{await api.post('/api/reading-lists/'+encodeURIComponent(list.id)+'/items',{comicId:selected.id});setAddingToList('');notify('Story added to '+list.title+'.');}catch(error){notify(error instanceof Error?error.message:'Could not add story to that list.');}}}>{list.title}</button>)}{!readingLists.length&&<p className="muted">Create your first reading list in Profile.</p>}<button className="outline-btn" onClick={()=>setAddingToList('')}>Close</button></div>}
            <div className="story-content-summary">
              <b>{selected.storyType === 'novel' ? storyContent.chapters.filter(ch => !ch.status || ch.status === 'published').length + ' chapters available' : episodeGroups.length + ' episodes available'}</b>
              <span>Choose a chapter or episode to open the dedicated reading screen.</span>
              <button className="gold-btn" onClick={() => navigate('chapters')}>Open chapter list <BookOpen size={16}/></button>
            </div>
            <StoryReviews comicId={selected.id} user={user} onSignIn={signIn} />
            <div className="creator-box">
              <Users />
              <div>
                <b>Follow the producer</b>
                <span>See the creator's profile and other comics.</span>
              </div>
              <button
                className="outline-btn"
                onClick={() => openCreator(selected.authorId)}
              >
                View profile
              </button>
            </div>
          </section>
        )}

        {page === 'chapters' && selected && (
          <section className="chapter-list-page">
            <BackButton onClick={() => navigate('comic')} />
            <div className="chapter-list-story">
              {selected.cover ? <img src={selected.cover} alt={selected.title}/> : <div className="chapter-list-cover"><BookOpen/></div>}
              <div><span className="eyebrow">{selected.storyType === 'novel' ? 'NOVEL' : 'COMIC'}</span><h1>{selected.title}</h1><p>By {selected.authorName}</p><small>{selected.storyType === 'novel' ? storyContent.chapters.filter(ch => !ch.status || ch.status === 'published').length + ' chapters' : episodeGroups.length + ' episodes'}</small></div>
            </div>
            <div className="section-title"><h2>{selected.storyType === 'novel' ? 'Choose a chapter' : 'Choose an episode'}</h2></div>
            {selected.storyType === 'novel' ? (
              storyContent.chapters.filter(ch => !ch.status || ch.status === 'published').sort((x,y)=>(x.chapterNumber||0)-(y.chapterNumber||0)).map((chapter,index) => (
                <button className="chapter-list-row" key={chapter.id} onClick={() => openChapter(chapter)}>
                  <span><b>Chapter {chapter.chapterNumber || index+1}</b><strong>{chapter.title}</strong></span><span className="chapter-access">Read <span>›</span></span>
                </button>
              ))
            ) : (
              episodeGroups.map((episode,index) => (
                <button className="chapter-list-row" key={episode.episodeNumber} onClick={() => openEpisode(episode.episodeNumber)}>
                  <span><b>Episode {episode.episodeNumber}</b><strong>{episode.panels.length} panels</strong></span><span className="chapter-access">Read <span>›</span></span>
                </button>
              ))
            )}
            {selected.storyType === 'novel' && !storyContent.chapters.some(ch => !ch.status || ch.status === 'published') && <Empty title="Chapters are being prepared" text="Published chapters will appear here."/>}
            {selected.storyType !== 'novel' && !episodeGroups.length && <Empty title="Episodes are being prepared" text="Published comic panels will appear here."/>}
          </section>
        )}

        {page === 'reader' && selected && (
          <section className={selected.storyType === 'novel' ? 'novel-reader-page' : 'comic-reader-page'}>
            <BackButton onClick={() => navigate('chapters')} />
            {selected.storyType === 'novel' ? (
              selectedChapter ? <>
                <div className="reader-chapter-heading"><span className="eyebrow">{selected.title}</span><h1>Chapter {selectedChapter.chapterNumber || 1}</h1><h2>{selectedChapter.title}</h2></div>
                <div className="reader-audio-toolbar">
                  <div><b>Audio reading</b><small>Listen to this chapter while you read or with your screen off.</small>
                    <select value={audioVoice} disabled={audioPlaying || audioLoading} onChange={event => {setAudioVoice(event.target.value);localStorage.setItem('pn-audio-voice',event.target.value);}}>
                      <option value="en-US-ChristopherNeural">Strong &amp; Bold Male</option><option value="en-US-GuyNeural">Calm Male</option><option value="en-US-AriaNeural">Warm &amp; Expressive Female</option><option value="en-US-JennyNeural">Soft Female</option>
                    </select>
                  </div>
                  {audioLoading ? <button className="gold-btn" disabled>Preparing audio…</button> : audioPlaying ? <button className="outline-btn" onClick={pauseNarration}><Pause size={16}/> Pause</button> : audioPaused ? <button className="gold-btn" onClick={() => void playNarration(selectedChapter.chapterNumber)}><Volume2 size={16}/> Resume</button> : <button className="gold-btn" onClick={() => void playNarration(selectedChapter.chapterNumber)}><Volume2 size={16}/> Listen</button>}
                  {(audioPlaying || audioPaused) && <button className="outline-btn" onClick={stopNarration}><Square size={15}/> Stop</button>}
                </div>
                <article className="chapter-reader"><ChapterDiscussion comicId={selected.id} chapterNumber={selectedChapter.chapterNumber || 1} content={selectedChapter.content} user={user} onSignIn={signIn} onBookmark={async (paragraphIndex,anchorText) => { if (!user) { notify('Sign in to bookmark a paragraph.'); return; } try { await api.post('/api/bookmarks',{comicId:selected.id,chapterNumber:selectedChapter.chapterNumber || 1,paragraphIndex,anchorText}); notify('Paragraph bookmarked.'); } catch(error) { notify(error instanceof Error ? error.message : 'Could not save bookmark.'); } }} onProgress={paragraphIndex => { if (user) api.post('/api/reading/progress',{comicId:selected.id,chapterNumber:selectedChapter.chapterNumber || 1,paragraphIndex}).catch(()=>{}); }} /></article>
                <div className="reader-chapter-navigation">
                  <span className="muted">Chapter {Math.max(1,storyContent.chapters.filter(ch=>!ch.status||ch.status==='published').sort((a,b)=>(a.chapterNumber||0)-(b.chapterNumber||0)).findIndex(ch=>ch.id===selectedChapter.id)+1)} of {storyContent.chapters.filter(ch=>!ch.status||ch.status==='published').length}</span>
                  <div className="reader-episode-actions">
                    {adjacentPublishedChapter(storyContent.chapters,selectedChapter.id,-1)&&<button className="outline-btn" onClick={()=>{const chapter=adjacentPublishedChapter(storyContent.chapters,selectedChapter.id,-1);if(chapter){stopNarration();setSelectedChapter(chapter);window.scrollTo({top:0,behavior:'smooth'});}}}>Previous chapter</button>}
                    {adjacentPublishedChapter(storyContent.chapters,selectedChapter.id,1)&&<button className="gold-btn" onClick={()=>{const chapter=adjacentPublishedChapter(storyContent.chapters,selectedChapter.id,1);if(chapter){stopNarration();setSelectedChapter(chapter);window.scrollTo({top:0,behavior:'smooth'});}}}>Next chapter <ArrowLeft className="flip" size={16}/></button>}
                  </div>
                </div>
              </> : <Empty title="Choose a chapter" text="Return to the chapter list and select a chapter to begin reading."/>
            ) : (
              <>
                <div className="comic-auto-toolbar">
                  <div><b>Comic auto-scroll</b><small>Scroll down automatically through the vertical panels.</small></div>
                  <button className="gold-btn" onClick={() => setAutoScrollEnabled(value => !value)}>{autoScrollEnabled ? 'Pause scrolling' : 'Start auto-scroll'}</button>
                  <label>Speed <select value={autoScrollSpeed} onChange={event => setAutoScrollSpeed(Number(event.target.value))}><option value={1}>Very slow</option><option value={2}>Slow</option><option value={3}>Normal</option><option value={4}>Fast</option><option value={5}>Very fast</option></select></label>
                </div>
                <div className="comic-reader-episode" ref={comicReaderRef}><span className="eyebrow">EPISODE {selectedEpisodeNumber}</span>{(episodeGroups.find(item=>item.episodeNumber===selectedEpisodeNumber)?.panels || []).map(panel=><img key={panel.id} src={panel.url} alt={'Episode '+selectedEpisodeNumber+', panel '+(panel.episodePanelNumber||panel.panelNumber)} loading="lazy" onClick={() => { if (user) api.post('/api/reading/progress',{comicId:selected.id,panelNumber:panel.panelNumber}).catch(()=>{}); }}/>)}</div>
                <div className="reader-episode-actions">
                  {episodeGroups.filter(item=>item.episodeNumber<selectedEpisodeNumber).slice(-1).map(item=><button className="outline-btn" key={item.episodeNumber} onClick={()=>{setSelectedEpisodeNumber(item.episodeNumber);setAutoScrollEnabled(false);window.scrollTo({top:0,behavior:'smooth'});}}>Previous episode</button>)}
                  <span className="muted">Episode {Math.max(1,episodeGroups.findIndex(item=>item.episodeNumber===selectedEpisodeNumber)+1)} of {episodeGroups.length}</span>
                  {episodeGroups.filter(item=>item.episodeNumber>selectedEpisodeNumber).slice(0,1).map(item=><button className="gold-btn" key={item.episodeNumber} onClick={()=>{setSelectedEpisodeNumber(item.episodeNumber);setAutoScrollEnabled(false);window.scrollTo({top:0,behavior:'smooth'});}}>Next episode <ArrowLeft className="flip" size={16}/></button>)}
                </div>
              </>
            )}
          </section>        )}

        {page === 'creator' && creator && (
          <section>
            <BackButton onClick={() => navigate('explore')} />            <PageHeading
              eyebrow="CREATOR PROFILE"
              title={creator.displayName}
              subtitle={'@' + creator.handle}
            />
            <div className="stats-grid">
              <Stat value={creator.followers} label="Followers" />
              <Stat value={creator.following} label="Following" />
            </div>
            <button className="gold-btn" onClick={() => follow(creator.userId)}>
              {user?.userId === creator.userId
                ? 'Your profile'
                : 'Follow producer'}{' '}              <Users size={16} />
            </button>
            <div className="section-title">              <h2>Published comics</h2>
            </div>
            <div className="comic-grid">
              {comics
                .filter(
                  c => c.authorId === creator.userId && c.status === 'published'
                )
                .map(c => (
                  <ComicCard
                    key={c.id}
                    comic={c}
                    onOpen={() => openComic(c)}
                    onCreator={() => openCreator(c.authorId)}
                  />
                ))}
            </div>
          </section>
        )}
        {page === 'admin' && (
          <section>            <BackButton onClick={() => navigate('profile')} />
            <PageHeading
              eyebrow="PRIVATE OWNER AREA"              title="Admin Dashboard"
              subtitle="Owner-only moderation and platform controls."
            />
            {!isOwner ? (
              <div className="notice-card">
                <ShieldCheck />
                This dashboard is restricted to the verified app owner account.
              </div>
            ) : (
              <>
                <div className="owner-banner">
                  <ShieldCheck />
                  <div>
                    <b>Owner access verified</b>
                    <span>
                      Unlimited owner privileges are active for this account.
                    </span>
                  </div>
                </div>
                <div className="pin-card admin-ai-card" aria-label="Payment settings test mode">
                  <h3><ShieldCheck size={18} /> Payment Settings</h3>
                  <p>Paystack test mode is selected for development. This area is for preparing and checking payment flows without collecting real money.</p>
                  <div className="owner-banner">
                    <ShieldCheck />
                    <div>
                      <b>Test mode · Live payments disabled</b>
                      <span>No real charges will be made from this development setup.</span>
                    </div>
                  </div>
                  <div className="ai-story-settings">
                    <div><b>Payment provider</b><p className="muted">Paystack</p></div>
                    <div><b>Environment</b><p className="muted">Test / Sandbox</p></div>
                  </div>
                  <div className="section-title"><h3>Payment features being prepared</h3></div>
                  <div className="profile-links">
                    <div className="profile-link"><div><b>Coin purchases</b><span>Test checkout and verified coin delivery</span></div></div>
                    <div className="profile-link"><div><b>Premium subscriptions</b><span>Test subscription activation and expiry</span></div></div>
                    <div className="profile-link"><div><b>Voucher purchases</b><span>Test voucher delivery and redemption</span></div></div>
                    <div className="profile-link"><div><b>Transactions</b><span>Payment status and transaction history</span></div></div>
                  </div>
                  <p className="muted">Only the adult who owns and manages the approved Paystack merchant account should enter these test credentials. The secret key is sent to the private server and stored in Supabase Vault; it is never shown again.</p>
                  <label>Paystack test public key
                    <input type="password" value={paystackPublicKeyInput} onChange={event=>setPaystackPublicKeyInput(event.target.value)} placeholder="pk_test_…" autoComplete="off" spellCheck={false} autoCapitalize="none" />
                  </label>
                  <label>Paystack test secret key
                    <input type="password" value={paystackSecretKeyInput} onChange={event=>setPaystackSecretKeyInput(event.target.value)} placeholder="sk_test_…" autoComplete="new-password" spellCheck={false} autoCapitalize="none" />
                  </label>
                  <div className="owner-banner">
                    <ShieldCheck />
                    <div><b>{paystackTestConfigured ? 'Test credentials saved' : 'Test credentials not connected'}</b><span>{paystackTestConfigured ? 'Both test keys are stored securely. Live mode remains disabled.' : 'Both test keys are required. Do not enter live keys here.'}</span></div>
                  </div>
                  <button className="gold-btn" onClick={savePaystackTestCredentials} disabled={paystackTestSaving || !pinVerified || !paystackPublicKeyInput.trim() || !paystackSecretKeyInput.trim()}>{paystackTestSaving ? 'Saving securely…' : 'Save Paystack test keys'}</button>
                  <label>Paystack test webhook signing secret
                    <input type="password" value={paystackWebhookSecretInput} onChange={event=>setPaystackWebhookSecretInput(event.target.value)} placeholder="whsec_…" autoComplete="new-password" spellCheck={false} autoCapitalize="none" />
                  </label>
                  <div className="owner-banner">
                    <ShieldCheck />
                    <div><b>{paystackWebhookConfigured ? 'Webhook signing secret saved' : 'Webhook signing secret not connected'}</b><span>Use the test-mode webhook signing secret, not a live-mode secret.</span></div>
                  </div>
                  <button className="gold-btn" onClick={savePaystackWebhookSecret} disabled={paystackWebhookSaving || !pinVerified || !paystackWebhookSecretInput.trim()}>{paystackWebhookSaving ? 'Saving securely…' : 'Save webhook signing secret'}</button>
                  <p className="muted">Test webhook endpoint: https://frjyuajxxhxhpcgmuokd.supabase.co/functions/v1/phantom-api/api/paystack/webhook</p>
                  <p className="muted">Credential storage and signed webhook receipt are being prepared. Checkout, payment verification, and purchase fulfilment are not active yet.</p>
                </div>
                <div className="pin-card admin-ai-card">
                  <h3><ShieldCheck size={18} /> Groq API key</h3>
                  <p>Enter your key here. It is sent directly to the private server and stored encrypted in Supabase Vault. It is never saved in this browser or shown back on screen.</p>
                  <label>Groq API key
                    <input type="password" value={groqKeyInput} onChange={event=>setGroqKeyInput(event.target.value)} placeholder="Paste your gsk_ key here" autoComplete="new-password" spellCheck={false} autoCapitalize="none" />
                  </label>
                  <button className="gold-btn" onClick={saveGroqKey} disabled={groqKeySaving || !pinVerified || !groqKeyInput.trim()}>{groqKeySaving?'Saving securely…':'Save Groq API key'}</button>
                  <p className="muted">{groqKeyConfigured?'A Groq key is securely connected.':'No Groq key has been saved yet.'}</p>
                </div>
                <div className="pin-card admin-ai-card">
                  <h3><Sparkles size={18} /> Groq AI Story Factory</h3>
                  <p>Private producer tool. Choose up to three genres and let Groq's GPT-OSS model create an original story and its chapters.</p>
                  <label>Genres (choose 1–3)</label>
                  <div className="genre-options">
                    {genres.map(genre => (
                      <button type="button" key={genre} className={adminAiGenres.includes(genre) ? 'selected' : ''} onClick={() => setAdminAiGenres(current => current.includes(genre) ? current.filter(item => item !== genre) : current.length < 3 ? [...current,genre] : current)} aria-pressed={adminAiGenres.includes(genre)}>{genre}</button>
                    ))}
                  </div>
                  <label>Story idea or theme (optional)
                    <textarea value={adminAiPremise} onChange={event => setAdminAiPremise(event.target.value)} maxLength={3000} placeholder="Example: A quiet student discovers an ancient secret hidden beneath their city…" rows={3} />
                  </label>
                  <div className="ai-story-settings">
                    <label>Chapters (1–100)
                      <input type="number" min={1} max={100} value={adminAiChapterCount} onChange={event => setAdminAiChapterCount(Math.max(1,Math.min(100,Number(event.target.value)||1)))} />
                    </label>
                    <label>Words per chapter (500–700)
                      <input type="number" min={500} max={700} step={50} value={adminAiWords} onChange={event => setAdminAiWords(Math.max(500,Math.min(700,Number(event.target.value)||500)))} />
                    </label>
                  </div>
                  <button className="gold-btn" onClick={generateAdminStory} disabled={adminAiBusy || !pinVerified}>
                    {adminAiBusy ? 'Generating…' : 'Generate story with Groq'}
                  </button>
                  {adminAiProgress && <p className="ai-progress">{adminAiProgress}</p>}
                  {adminAiStoryId && !adminAiBusy && !adminAiPublished && adminAiNextChapter<=adminAiOutline.length && (
                    <button className="outline-btn" onClick={continueAdminStory}>Continue generation from Chapter {adminAiNextChapter}</button>
                  )}
                  {adminAiPublished && <div className="owner-banner"><Check size={18}/><div><b>{adminAiTitle}</b><span>{adminAiOutline.length} chapters published on Phantom Novels.</span></div></div>}
                  {adminAiCoverPrompt && <details className="ai-cover-concept"><summary>Generated book-cover concept (text prompt)</summary><p>{adminAiCoverPrompt}</p><small>Groq creates the cover concept text, not the image itself. No Gemini image generator is used.</small></details>}
                </div>
                <div className="section-title">
                  <h2>Story review queue</h2>
                  <button className="text-btn" onClick={loadQueue}>
                    Refresh
                  </button>
                </div>
                {adminQueue.length ? (
                  adminQueue.map(c => (
                    <div className="queue-card" key={c.id}>
                      <div>
                        <b>{c.title}</b>
                        <span>
                          {c.authorName} · submitted{' '}
                          {new Date(c.createdAt).toLocaleDateString()}
                        </span>
                        <p>{c.synopsis}</p>
                      </div>
                      <div className="queue-actions">
                        <button
                          className="approve"
                          onClick={() => decide(c.id, 'published')}
                        >
                          <Check size={15} /> Approve
                        </button>
                        <button
                          className="reject"
                          onClick={() => decide(c.id, 'rejected')}
                        >
                          <X size={15} /> Decline
                        </button>
                      </div>
                    </div>
                  ))
                ) : (
                  <Empty
                    title="No stories awaiting review"
                    text="New novel and comic submissions will appear here."
                  />
                )}
                <div className="pin-card"><h3>Admin security</h3><p>Your dashboard PIN is checked on the server. You must enter it whenever you open the Admin Dashboard. It is not saved in your browser.</p><label>Change dashboard PIN<input type="password" inputMode="numeric" maxLength={12} value={newPin} onChange={e => setNewPin(e.target.value.replace(/\D/g,'').slice(0,12))} placeholder="New 6–12 digit PIN"/></label><button className="outline-btn" onClick={changeAdminPin}>Change PIN</button></div>
              </>
            )}
          </section>
        )}
      </main>

      {page !== 'recommended' && <nav className="bottom-nav">
        <NavItem
          icon={<BookOpen />}
          label="Home"
          active={page === 'home'}
          onClick={() => navigate('home')}
        />
        <NavItem
          icon={<Compass />}
          label="Explore"
          active={page === 'explore'}
          onClick={() => navigate('explore')}
        />
        <NavItem
          icon={<Search />}
          label="Search"
          active={page === 'search'}
          onClick={() => navigate('search')}
        />
        <NavItem
          icon={<Library />}
          label="Library"
          active={page === 'library'}
          onClick={() => navigate('library')}
        />
        <NavItem
          icon={<UserRound />}
          label="Profile"
          active={page === 'profile'}
          onClick={() => navigate('profile')}
        />
      </nav>}

      {agreementKind && user && agreementLoaded && !nameRequired && (<div className="modal-backdrop rights-backdrop"><div className="modal-card rights-card" role="dialog" aria-modal="true" aria-labelledby="rights-heading">
        <div className="vip-crown"><ShieldCheck/></div>
        <span className="eyebrow">{agreementKind==='reader'?'READER GUIDELINES':'CREATOR GUIDELINES'}</span>
        <h2 id="rights-heading">{agreementKind==='reader'?'Reader Rights & Responsibilities':'Author Rights & Responsibilities'}</h2>
        {agreementKind==='reader' ? <><p>Before continuing, please review the basic rules for using Phantom Novels.</p><ul><li>Respect authors’ copyright and do not copy or redistribute stories without permission.</li><li>Follow community rules and treat other readers and creators respectfully.</li><li>Use reporting tools to flag content or behaviour that may break the rules.</li><li>Keep your account secure and review the privacy information when provided.</li><li>Access to paid or locked chapters follows the app’s displayed unlock rules.</li></ul></> : <><p>These guidelines apply when you create and submit stories on Phantom Novels.</p><ul><li>Submit work you own or have permission to publish; do not plagiarise or infringe copyright.</li><li>Keep story descriptions, tags and content warnings accurate.</li><li>Follow platform rules and audience-suitability requirements.</li><li>Contract, chapter-lock, payment and revenue terms must be shown and accepted separately before they apply.</li><li>You may report problems or appeal a publishing decision through the platform.</li></ul></>}
        <small>Agreement version 1.0 · Acceptance is saved to your account with the date and time.</small>
        <button className="gold-btn" disabled={agreementBusy} onClick={async()=>{setAgreementBusy(true);try{await api.post('/api/agreements/accept',{agreementType:agreementKind,version:'1.0'});if(agreementKind==='reader'){setReaderAgreementAccepted(true);localStorage.removeItem('pn-reader-rights-deferred');setAgreementKind(null);}else{setAuthorAgreementAccepted(true);setAgreementKind(null);setPage('writer');window.scrollTo({top:0,behavior:'smooth'});}}catch(error){notify(error instanceof Error?error.message:'Agreement could not be saved.');}finally{setAgreementBusy(false);}}}>{agreementBusy?'Saving…':'Agree and continue'}</button>
        <button className="outline-btn" disabled={agreementBusy} onClick={()=>{if(agreementKind==='reader')localStorage.setItem('pn-reader-rights-deferred',user.userId);setAgreementKind(null);}}>{agreementKind==='reader'?'Read later':'Cancel'}</button>
      </div></div>)}
      {nameRequired && user && (<div className="modal-backdrop name-gate"><div className="modal-card preference-gate">{preferenceStep ? <><div className="preference-brand"><div className="vip-crown"><Crown/></div><span>PHANTOM <b>NOVELS</b></span><small>Read · Write · Earn</small></div><h2>Choose Your Preferences</h2><p>Help us personalize your reading experience.</p><div className="preference-section"><h3>Gender Preference</h3><small>Select the gender you prefer in the stories you read.</small><div className="gender-options">{genderOptions.map(option=><button type="button" key={option} className={genderPreference===option?'selected':''} onClick={()=>setGenderPreference(option)} aria-pressed={genderPreference===option}>{option}</button>)}</div></div><div className="preference-section"><h3>Genre Preference</h3><small>Select the genres you enjoy · multiple choice</small><div className="genre-options">{genres.map(genre=><button type="button" key={genre} className={genrePreferences.includes(genre)?'selected':''} onClick={()=>setGenrePreferences(current=>current.includes(genre)?current.filter(item=>item!==genre):[...current,genre])} aria-pressed={genrePreferences.includes(genre)}>{genrePreferences.includes(genre)&&<Check size={14}/>} {genre}</button>)}</div></div><button className="gold-btn" onClick={()=>{if(!genderPreference||genrePreferences.length===0){notify('Choose a gender preference and at least one genre.');return;}setPreferenceStep(false);}}>Continue <ArrowLeft className="continue-arrow" size={17}/></button><small className="preference-footnote">You can change these later in your profile settings.</small></> : <><div className="vip-crown"><UserRound/></div><h2>Choose your Phantom name</h2><p>This name appears on your profile and stories. Each name can belong to only one account.</p><label>Display name<input value={nameInput} onChange={e=>setNameInput(e.target.value)} maxLength={24} placeholder="Choose a unique name" autoComplete="nickname"/></label><button className="gold-btn" onClick={claimDisplayName} disabled={busy}>{busy?'Saving…':'Reserve my name'}</button><button className="outline-btn" onClick={()=>setPreferenceStep(true)}>Back to preferences</button></>}</div></div>)}
      {editProfileOpen && (<div className="modal-backdrop" onClick={()=>setEditProfileOpen(false)}><div className="modal-card profile-edit-modal" onClick={e=>e.stopPropagation()}><button className="close-btn" onClick={()=>setEditProfileOpen(false)}><X/></button><h2>Edit profile</h2><div className={`profile-avatar edit-avatar frame-${avatarFrame}`}>{avatarPreview ? <img src={avatarPreview} alt="Profile preview"/> : (editName || 'P').slice(0,1).toUpperCase()}</div><label>Profile picture<input type="file" accept="image/*" onChange={e=>chooseAvatar(e.target.files?.[0])}/><small>JPG, PNG or WebP · up to 2 MB</small></label><label>Display name<input value={editName} onChange={e=>setEditName(e.target.value)} maxLength={24}/><small>Your name must be unique across Phantom Novels.</small></label><label>Avatar frame<select value={avatarFrame} onChange={e=>setAvatarFrame(e.target.value)}><option value="gold">Gold frame</option><option value="violet">Violet frame</option><option value="rose">Rose frame</option><option value="plain">No frame</option></select></label><button className="gold-btn" onClick={saveProfile} disabled={busy}>{busy?'Saving…':'Save profile'}</button></div></div>)}
      {pinGateOpen && (<div className="modal-backdrop" onClick={() => setPinGateOpen(false)}><div className="modal-card" onClick={e => e.stopPropagation()}><div className="vip-crown"><ShieldCheck/></div><h2>{pinSetupMode ? 'Create your Admin PIN' : 'Enter Admin PIN'}</h2><p>{pinSetupMode ? 'Set a private 6–12 digit PIN. This will be required each time you open the Admin Dashboard.' : 'Enter your private PIN to unlock the Admin Dashboard on this phone.'}</p><input className="pin-entry" type="password" inputMode="numeric" autoComplete="off" maxLength={12} value={pinInput} onChange={e => setPinInput(e.target.value.replace(/\D/g,'').slice(0,12))} placeholder="6–12 digit PIN"/><button className="gold-btn" onClick={submitAdminPin}>{pinSetupMode ? 'Set PIN and continue' : 'Unlock dashboard'}</button><button className="outline-btn" onClick={() => setPinGateOpen(false)}>Cancel</button></div></div>)}
      {breakReminderOpen && (
        <div className="modal-backdrop" role="presentation">
          <section className="modal-card break-reminder-card" role="dialog" aria-modal="true" aria-labelledby="break-reminder-title">
            <div className="vip-crown"><Clock3/></div>
            <span className="eyebrow">A LITTLE WELLNESS REMINDER</span>
            <h2 id="break-reminder-title">Take a little break</h2>
            <p>You've been using Phantom Novels for one hour and thirty minutes. Take a moment to rest your eyes and stretch.</p>
            <button className="gold-btn" onClick={()=>{setBreakReminderOpen(false);activeUseSecondsRef.current=0;}}>I'll take a break</button>
            <button className="outline-btn" onClick={()=>{setBreakReminderOpen(false);activeUseSecondsRef.current=0;}}>Dismiss and continue</button>
            <small>This reminder never interrupts audio narration. Time is counted only while the app is visible.</small>
          </section>
        </div>
      )}
      {subscriptionPromptOpen && user && !isOwner && (
        <div className="modal-backdrop" onClick={() => setSubscriptionPromptOpen(false)}>
          <div className="modal-card" onClick={event => event.stopPropagation()}>
            <button className="close-btn" onClick={() => setSubscriptionPromptOpen(false)}><X /></button>
            <div className="vip-crown"><Crown /></div>
            <span className="eyebrow">PHANTOM MEMBERSHIP</span>
            <h2>Keep listening with Phantom VIP</h2>
            <p>Audiobook narration is free for your first 30 days. After that, a subscription will be required to keep listening. Subscription payments are not active yet, so you cannot be charged.</p>
            <button className="gold-btn" onClick={() => { setSubscriptionPromptOpen(false); navigate('privileges'); setVipOpen(true); }}>View subscription</button>
            <button className="outline-btn" onClick={() => setSubscriptionPromptOpen(false)}>Maybe later</button>
          </div>
        </div>
      )}
      {showInstall && (
        <div className="modal-backdrop" onClick={() => setShowInstall(false)}>
          <div className="modal-card" onClick={e => e.stopPropagation()}>
            <button className="close-btn" onClick={() => setShowInstall(false)}>
              <X />
            </button>
            <div className="vip-crown">
              <Download />
            </div>
            <h2>Install Phantom Novels</h2>
            <p>
              After installation, you can open Phantom Novels directly from your
              phone's home screen.
            </p>
            {installPrompt ? (
              <button className="gold-btn" onClick={installApp}>
                Install app <Download size={16} />
              </button>
            ) : (
              <ol>
                <li>Open your browser menu (⋮).</li>
                <li>
                  Choose <b>Add to Home screen</b> or <b>Install app</b>.
                </li>
                <li>
                  Confirm. The Phantom Novels icon will appear on your home
                  screen.
                </li>
              </ol>
            )}
            <button
              className="outline-btn"
              onClick={() => setShowInstall(false)}
            >
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function ComicCard({
  comic,
  onOpen,
  onCreator,
}: {
  comic: Comic;
  onOpen: () => void;
  onCreator: () => void;
}) {
  const visibleTags = [...(comic.genres?.length ? comic.genres : [comic.genre||'']), ...(comic.tags || [])]
    .filter((tag, index, all): tag is string => Boolean(tag) && all.findIndex(item => item?.toLowerCase() === tag?.toLowerCase()) === index)
    .slice(0, 3);
  return (
    <article className="comic-card">
      <button className="cover-placeholder" onClick={onOpen} aria-label={`Open ${comic.title}`}>
        {comic.cover ? <img src={comic.cover} alt={comic.title} /> : <><BookOpen size={32} /><span>PHANTOM NOVELS</span></>}
      </button>
      <div className="comic-info">
        <button className="comic-title" onClick={onOpen}>{comic.title}</button>
        <div className="comic-card-tags">{visibleTags.map(tag => <span key={tag}>{tag}</span>)}</div>
      </div>
    </article>
  );
}
function adjacentPublishedChapter(chapters:StoryContent['chapters'],currentId:string,direction:-1|1) {
  const ordered=chapters.filter(ch=>!ch.status||ch.status==='published').sort((a,b)=>(a.chapterNumber||0)-(b.chapterNumber||0));
  const index=ordered.findIndex(ch=>ch.id===currentId);
  if(index<0)return null;
  return ordered[index+direction]||null;
}

function ChapterDiscussion({comicId,chapterNumber,content,user,onSignIn,onBookmark,onProgress}:{comicId:string;chapterNumber:number;content:string;user:User|null;onSignIn:()=>void;onBookmark:(index:number,text:string)=>void;onProgress:(index:number)=>void}) {
  const [comments,setComments]=useState<any[]>([]);
  const [drafts,setDrafts]=useState<Record<string,string>>({});
  const [replyingTo,setReplyingTo]=useState<Record<number,string>>({});
  const [open,setOpen]=useState<number[]>([]);
  const [busy,setBusy]=useState(false);
  const [loading,setLoading]=useState(false);
  const [discussionError,setDiscussionError]=useState('');
  const refreshToken=useRef(0);
  const paragraphs=content.split(/\n\s*\n/).map(text=>text.trim()).filter(Boolean);
  async function refresh(){
    const token=++refreshToken.current;
    setLoading(true);
    setDiscussionError('');
    try {
      const result=await api.get('/api/comics/'+encodeURIComponent(comicId)+'/comments');
      if(token===refreshToken.current)setComments((result.data.items||[]).filter((item:any)=>item.chapterNumber===chapterNumber));
    } catch(error) {
      if(token===refreshToken.current)setDiscussionError(error instanceof Error?error.message:'Comments could not be loaded.');
    } finally { if(token===refreshToken.current)setLoading(false); }
  }
  useEffect(()=>{void refresh();return()=>{refreshToken.current+=1;};},[comicId,chapterNumber]);
  async function post(index:number,parentId?:string){
    if(!user){onSignIn();return;}
    const draftKey = parentId || String(index);
    const body=(drafts[draftKey]||'').trim();
    if(!body || busy)return;
    setBusy(true);
    setDiscussionError('');
    try {
      await api.post('/api/comics/'+encodeURIComponent(comicId)+'/comments',{chapterNumber,paragraphIndex:index,anchorText:paragraphs[index],body,parentId});
      setDrafts(current=>({...current,[draftKey]:''}));
      setReplyingTo(current=>({...current,[index]:''}));
      await refresh();
    } catch(error) { setDiscussionError(error instanceof Error?error.message:'Comment could not be posted.'); }
    finally { setBusy(false); }
  }
  return <div className="chapter-discussion">
    <div className="discussion-status" aria-live="polite">
      <span>{loading?'Loading comments…':comments.length+' comments in this chapter'}</span>
      <button type="button" className="text-btn" onClick={()=>void refresh()} disabled={loading}>{loading?'Refreshing…':'Refresh comments'}</button>
      {discussionError&&<p role="alert">{discussionError}</p>}
    </div>
    {paragraphs.map((paragraph,index)=>{
      const thread=comments.filter(item=>item.paragraphIndex===index);
      const roots=thread.filter(item=>!item.parentId);
      const isOpen=open.includes(index);
      return <div className="paragraph-block" id={`paragraph-${comicId}-${chapterNumber}-${index}`} key={index} onMouseUp={()=>onProgress(index)}>
        <p>{paragraph}</p>
        <div className="paragraph-tools">
          <button type="button" onClick={()=>onBookmark(index,paragraph)}>Bookmark</button>
          <button type="button" onClick={()=>setOpen(items=>items.includes(index)?items.filter(item=>item!==index):[...items,index])}>Comment on this paragraph ({thread.length})</button>
        </div>
        {isOpen&&<div className="paragraph-thread">
          <blockquote>{paragraph.length>180?paragraph.slice(0,180)+'…':paragraph}</blockquote>
          {roots.map(item=><div className="reader-comment" key={item.id}><b>{item.displayName}</b><p>{item.body}</p><small>{new Date(item.createdAt).toLocaleString()}</small>{thread.filter(reply=>reply.parentId===item.id).map(reply=><div className="reader-reply" key={reply.id}><b>{reply.displayName}</b><p>{reply.body}</p><small>{new Date(reply.createdAt).toLocaleString()}</small></div>)}{user&&<button className="reply-link" onClick={()=>setReplyingTo(current=>({...current,[index]:item.id}))}>Reply</button>}</div>)}
          {user?<><textarea value={drafts[replyingTo[index]||String(index)]||''} onChange={event=>setDrafts(current=>({...current,[replyingTo[index]||String(index)]:event.target.value}))} maxLength={2000} placeholder={replyingTo[index]?'Write a reply…':'Add your comment…'}/><small className="muted">{(drafts[replyingTo[index]||String(index)]||'').length}/2,000 characters</small><button className="gold-btn" disabled={busy||!(drafts[replyingTo[index]||String(index)]||'').trim()} onClick={()=>post(index,replyingTo[index]||undefined)}>{busy?'Posting…':replyingTo[index]?'Post reply':'Post comment'}</button>{replyingTo[index]&&<button className="text-btn" onClick={()=>setReplyingTo(current=>({...current,[index]:''}))}>Cancel reply</button>}</>:<button className="outline-btn" onClick={onSignIn}>Sign in to comment</button>}
        </div>}
      </div>;
    })}
  </div>;
}

function StoryReviews({comicId,user,onSignIn}:{comicId:string;user:User|null;onSignIn:()=>void}) {
  const [reviews,setReviews]=useState<any[]>([]);
  const [rating,setRating]=useState(5);
  const [body,setBody]=useState('');
  const [average,setAverage]=useState(0);
  const [count,setCount]=useState(0);
  const [busy,setBusy]=useState(false);
  async function refresh(){try{const result=await api.get('/api/comics/'+encodeURIComponent(comicId)+'/reviews');setReviews(result.data.items||[]);setAverage(result.data.average||0);setCount(result.data.count||0);}catch{}}
  useEffect(()=>{void refresh();},[comicId]);
  async function submit(){
    if(!user){onSignIn();return;}
    if(busy)return;
    const cleanBody=body.trim();
    if(!cleanBody){alert('Write a short review before submitting.');return;}
    if(cleanBody.length>1200){alert('Reviews must be 1,200 characters or fewer.');return;}
    setBusy(true);
    try{await api.post('/api/comics/'+encodeURIComponent(comicId)+'/reviews',{rating,body:cleanBody});setBody('');await refresh();}
    catch(error){alert(error instanceof Error?error.message:'Review could not be saved.');}
    finally{setBusy(false);}
  }
  return <section className="story-reviews">
    <h2>Reader ratings & reviews</h2>
    <p className="review-average">{count?average.toFixed(1)+' / 5 · '+count+' review(s)':'Be the first to review this story'}</p>
    {reviews.map(item=><article className="reader-review" key={item.id}><b>{item.displayName}</b><span>{'★'.repeat(item.rating)}{'☆'.repeat(5-item.rating)}</span><p>{item.body}</p></article>)}
    <div className="review-compose"><b>Share your rating</b><div className="rating-picker">{[1,2,3,4,5].map(value=><button type="button" key={value} className={value<=rating?'chosen':''} onClick={()=>setRating(value)}>★</button>)}</div><textarea value={body} onChange={event=>setBody(event.target.value)} maxLength={1200} placeholder="What did you think of this story?"/><button className="gold-btn" onClick={submit} disabled={busy||!body.trim()}>{busy?'Saving…':'Submit review'}</button></div>
  </section>;
}

function PageHeading({
  eyebrow,
  title,
  subtitle,
}: {
  eyebrow: string;
  title: string;
  subtitle: string;
}) {
  return (
    <div className="page-heading">
      <span className="eyebrow">{eyebrow}</span>
      <h1>{title}</h1>
      <p>{subtitle}</p>
    </div>
  );
}
function Empty({ title, text }: { title: string; text: string }) {
  return (
    <div className="empty-state">
      <div className="empty-symbol">✦</div>
      <h3>{title}</h3>
      <p>{text}</p>
    </div>
  );
}
function Stat({ value, label }: { value: number|string; label: string }) {
  return (
    <div className="stat-card">
      <b>{typeof value === 'number' ? value.toLocaleString() : value}</b>
      <span>{label}</span>
    </div>
  );
}
function ProfileLink({
  icon,
  title,
  desc,
  onClick,
}: {
  icon: React.ReactNode;
  title: string;
  desc: string;
  onClick: () => void;
}) {
  return (
    <button className="profile-link" onClick={onClick}>
      <span className="link-icon">{icon}</span>
      <span className="link-copy">
        <b>{title}</b>
        <small>{desc}</small>
      </span>
      <span className="chevron">›</span>
    </button>
  );
}
function NavItem({
  icon,
  label,
  active,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      className={active ? 'nav-item active' : 'nav-item'}
      onClick={onClick}
    >
      {icon}
      <span>{label}</span>
    </button>
  );
}
function BackButton({ onClick }: { onClick: () => void }) {
  return (
    <button className="back-button" onClick={onClick}>
      <ArrowLeft size={17} /> Back
    </button>
  );
}
function SignInPanel({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div className="signin-panel">
      <LogIn size={28} />
      <h2>Sign in to continue</h2>
      <p>
        Create your reader identity, save comics, follow creators and submit
        your own work.
      </p>
      <button className="gold-btn" onClick={onSignIn}>
        Sign in / Create account
      </button>
    </div>
  );
}