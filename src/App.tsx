import { useDeferredValue, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Archive, ArrowDownToLine, ArrowRight, ArrowUpRight, Bot, Check, ChevronDown, ChevronRight, CircleAlert, Code2, Copy, FileCode2, FileText, Folder, FolderOpen, Globe2, Grid2X2, Layers3, List, LoaderCircle, Menu, PanelLeftClose, Pin, Plus, Puzzle, RefreshCw, Search, Settings2, ShieldCheck, SlidersHorizontal, Sparkles, Terminal, Unplug, X } from 'lucide-react';
import Markdown from 'react-markdown';
import { api, type Catalog, type Item, type Kind, type Source } from './types';
import ThemeControl from './ThemeControl';

const kinds: Kind[] = ['agent', 'skill', 'instruction', 'prompt'];
const labels: Record<Kind, string> = { agent: 'Agents', skill: 'Skills', instruction: 'Instructions', prompt: 'Prompts' };
const icons = { agent: Bot, skill: Sparkles, instruction: FileText, prompt: Terminal };
const scopeLabels = { global: 'Global', project: 'Project', extension: 'Extension', custom: 'Custom' };
const formatDate = (date: string) => new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(new Date(date));
const errorMessage = (error: unknown) => error instanceof Error ? error.message : 'Something went wrong.';

function readPins(): string[] {
  try {
    const value: unknown = JSON.parse(localStorage.getItem('workbench-pins') || '[]');
    return Array.isArray(value) ? value.filter((item): item is string => typeof item === 'string') : [];
  } catch { return []; }
}

function TypeIcon({ kind, small = false }: { kind: Kind; small?: boolean }) {
  const Icon = icons[kind];
  return <span className={`type-icon ${kind} ${small ? 'small' : ''}`}><Icon size={small ? 17 : 22} strokeWidth={1.7} /></span>;
}

function Modal({ title, children, close, busy = false }: { title: string; children: ReactNode; close: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="modal" aria-labelledby="modal-title" onCancel={event => { event.preventDefault(); if (!busy) close(); }} onClick={event => { if (event.target === event.currentTarget && !busy) close(); }}>
    <div className="modal-title"><h2 id="modal-title">{title}</h2><button type="button" className="icon-button" title="Close dialog" onClick={close} disabled={busy}><X size={19} /></button></div>
    {children}
  </dialog>;
}

export default function App() {
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [toast, setToast] = useState('');
  const [kind, setKind] = useState<Kind | 'all'>('all');
  const [scope, setScope] = useState('all');
  const [projectId, setProjectId] = useState<string | null>(null);
  const [projectFolder, setProjectFolder] = useState('');
  const [view, setView] = useState<'library' | 'sources'>('library');
  const [tab, setTab] = useState<'all' | 'pinned' | 'archived'>('all');
  const [layout, setLayout] = useState<'grid' | 'list'>('grid');
  const [sort, setSort] = useState('name');
  const [query, setQuery] = useState('');
  const search = useDeferredValue(query).toLowerCase();
  const [pins, setPins] = useState<string[]>(readPins);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [original, setOriginal] = useState('');
  const [version, setVersion] = useState('');
  const [preview, setPreview] = useState<'overview' | 'source'>('overview');
  const [busy, setBusy] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);
  const [modal, setModal] = useState<'project' | 'source' | 'create' | 'archive' | null>(null);
  const [formError, setFormError] = useState('');
  const [folder, setFolder] = useState('');
  const [newKind, setNewKind] = useState<Kind>('agent');
  const [newSource, setNewSource] = useState('');
  const [newName, setNewName] = useState('');
  const [newDescription, setNewDescription] = useState('');
  const [showMissing, setShowMissing] = useState(false);
  const [copiesOnly, setCopiesOnly] = useState(false);
  const [includeWorktrees, setIncludeWorktrees] = useState(true);
  const selected = catalog?.items.find(item => item.id === selectedId);
  const dirty = editing && draft !== original;
  const activeItems = catalog?.items.filter(item => !item.archived) || [];
  const project = catalog?.projects.find(value => value.id === projectId);

  async function refresh() {
    setLoading(true);
    setError('');
    try {
      const data = await api<Catalog>('/catalog');
      setCatalog(data);
      return data;
    } catch (failure) { setError(errorMessage(failure)); }
    finally { setLoading(false); }
  }

  useEffect(() => { void refresh(); }, []);
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(() => setToast(''), 4000);
    return () => window.clearTimeout(timer);
  }, [toast]);
  useEffect(() => {
    if (!dirty) return;
    const beforeUnload = (event: BeforeUnloadEvent) => { event.preventDefault(); };
    window.addEventListener('beforeunload', beforeUnload);
    return () => window.removeEventListener('beforeunload', beforeUnload);
  }, [dirty]);

  function allowLeave() { return !dirty || window.confirm('Discard your unsaved changes?'); }
  function navigate(nextKind: Kind | 'all', nextScope = 'all', nextProject: string | null = null) {
    if (!allowLeave()) return;
    setKind(nextKind); setScope(nextScope); setProjectId(nextProject); setView('library');
    setProjectFolder('');
    setCopiesOnly(false); setIncludeWorktrees(true);
    setTab('all'); setQuery(''); setSelectedId(null); setEditing(false); setMobileNav(false);
  }
  function openSources() {
    if (!allowLeave()) return;
    setView('sources'); setSelectedId(null); setEditing(false); setMobileNav(false);
  }
  function select(item: Item) {
    if (busy || !allowLeave()) return;
    setSelectedId(item.id); setDraft(item.content); setOriginal(item.content); setVersion(item.version);
    setEditing(false); setPreview('overview'); setError('');
  }
  function closeInspector() {
    if (busy || !allowLeave()) return;
    setSelectedId(null); setEditing(false);
  }
  function togglePin(id: string) {
    const next = pins.includes(id) ? pins.filter(value => value !== id) : [...pins, id];
    setPins(next);
    try { localStorage.setItem('workbench-pins', JSON.stringify(next)); } catch { setToast('Pin saved for this session only.'); }
  }
  function openModal(next: typeof modal) {
    if (next === 'create' && !allowLeave()) return;
    setFormError(''); setFolder(''); setModal(next);
    if (next === 'create') {
      const nextKind = kind === 'all' ? 'agent' : kind;
      setNewKind(nextKind); setNewName(''); setNewDescription('');
      const choices = creationSources(nextKind);
      setNewSource((choices.find(source => projectId ? source.projectId === projectId : source.scope === 'global') || choices[0])?.id || '');
    }
  }
  function creationSources(itemKind: Kind): Source[] {
    const directory = { agent: 'agents', skill: 'skills', instruction: 'instructions', prompt: 'prompts' }[itemKind];
    return catalog?.sources.filter(source => !source.readonly && (source.custom || source.path.replaceAll('\\', '/').endsWith(`/${directory}`) || source.path.replaceAll('\\', '/').endsWith('/.github'))) || [];
  }
  async function submitFolder(event: FormEvent) {
    event.preventDefault(); setBusy(true); setFormError('');
    try {
      const result = await api<{ id?: string }>(modal === 'project' ? '/projects' : '/sources', { method: 'POST', body: JSON.stringify({ path: folder }) });
      await refresh(); setModal(null); setToast(modal === 'project' ? 'Project connected' : 'Source connected');
      if (modal === 'project' && result.id) navigate('all', 'project', result.id);
    } catch (failure) { setFormError(errorMessage(failure)); } finally { setBusy(false); }
  }
  async function createItem(event: FormEvent) {
    event.preventDefault(); setBusy(true); setFormError('');
    try {
      const result = await api<{ id: string }>('/items', { method: 'POST', body: JSON.stringify({ sourceId: newSource, kind: newKind, slug: newName, description: newDescription }) });
      const data = await refresh();
      const item = data?.items.find(value => value.id === result.id);
      setModal(null); setView('library'); setKind(newKind); setTab('all'); setScope('all'); setProjectId(null); setProjectFolder(''); setQuery('');
      if (item) { setSelectedId(item.id); setDraft(item.content); setOriginal(item.content); setVersion(item.version); setEditing(true); setPreview('source'); }
      setToast('File created');
    } catch (failure) { setFormError(errorMessage(failure)); } finally { setBusy(false); }
  }
  async function save() {
    if (!selected) return;
    setBusy(true); setError('');
    try {
      const result = await api<{ version: string }>(`/items/${selected.id}`, { method: 'PUT', body: JSON.stringify({ content: draft, version }) });
      setOriginal(draft); setVersion(result.version); setEditing(false); await refresh(); setToast('Changes saved');
    } catch (failure) { setError(errorMessage(failure)); } finally { setBusy(false); }
  }
  async function archive() {
    if (!selected) return;
    setBusy(true); setFormError('');
    const action = selected.archived ? 'restore' : 'archive';
    try {
      await api(`/items/${selected.id}/${action}`, { method: 'POST', body: JSON.stringify({ version: selected.version }) });
      await refresh(); setSelectedId(null); setEditing(false); setModal(null); setToast(action === 'archive' ? 'File archived' : 'File restored');
    } catch (failure) { setFormError(errorMessage(failure)); } finally { setBusy(false); }
  }
  async function disconnect(id: string) {
    if (!window.confirm('Disconnect this project? Its files will stay on disk.')) return;
    setBusy(true);
    try { await api(`/projects/${id}`, { method: 'DELETE' }); await refresh(); setToast('Project disconnected'); }
    catch (failure) { setError(errorMessage(failure)); } finally { setBusy(false); }
  }
  async function disconnectSource(id: string) {
    if (!window.confirm('Disconnect this source? Its files will stay on disk.')) return;
    setBusy(true);
    try { await api(`/sources/${id}`, { method: 'DELETE' }); await refresh(); setToast('Source disconnected'); }
    catch (failure) { setError(errorMessage(failure)); } finally { setBusy(false); }
  }
  async function copy(content: string) {
    try { await navigator.clipboard.writeText(content); setToast('Copied to clipboard'); }
    catch { setError('Clipboard access was denied by the browser.'); }
  }
  function download(item: Item) {
    const url = URL.createObjectURL(new Blob([item.content], { type: 'text/markdown' }));
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = item.path.split(/[\\/]/).pop() || 'resource.md'; anchor.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  const filtered = (catalog?.items || []).filter(item =>
    (tab === 'archived' ? item.archived : !item.archived) &&
    (kind === 'all' || item.kind === kind) &&
    (scope === 'all' || item.scope === scope) &&
    (!projectId || item.projectId === projectId) &&
    (!projectId || !projectFolder || (projectFolder === '.' ? !item.projectRelativePath?.includes('/') : item.projectRelativePath?.startsWith(`${projectFolder}/`))) &&
    (tab !== 'pinned' || pins.includes(item.id)) &&
    (!copiesOnly || item.duplicateIds.length > 0) &&
    (includeWorktrees || !item.isWorktree) &&
    (!search || `${item.name} ${item.description} ${item.path} ${item.content}`.toLowerCase().includes(search)),
  ).sort((first, second) => sort === 'modified' ? second.modified.localeCompare(first.modified) : first.name.localeCompare(second.name));
  const title = project?.name || (scope === 'global' ? 'Global library' : scope === 'extension' ? 'Extension library' : kind === 'all' ? 'Your agent library' : labels[kind]);
  const projectName = (item: Item) => item.scope === 'project' ? catalog?.projects.find(value => value.id === item.projectId)?.name || 'Project' : scopeLabels[item.scope];
  const projectFolders = [...new Set((catalog?.items || []).filter(item => item.projectId === projectId && item.projectRelativePath).map(item => item.projectRelativePath!.split('/').slice(0, -1).join('/') || '.'))].sort();
  const scopedCount = activeItems.filter(item => (kind === 'all' || item.kind === kind) && (scope === 'all' || item.scope === scope) && (!projectId || item.projectId === projectId)).length;

  return <div className="app-shell">
    {mobileNav && <button className="nav-backdrop" aria-label="Close navigation" onClick={() => setMobileNav(false)} />}
    <aside className={`sidebar ${mobileNav ? 'mobile-open' : ''}`}>
      <a className="brand" href="#" onClick={event => { event.preventDefault(); navigate('all'); }}><img src="/workbench.svg" alt="" /><span>Workbench<span className="brand-caption">GITHUB COPILOT</span></span></a>
      <button className="workspace-switch" onClick={openSources}><span className="workspace-avatar"><Layers3 size={19} /></span><span>Personal workspace<small>Local environment</small></span><ChevronDown size={15} /></button>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Library">
        <button className={`nav-item ${view === 'library' && kind === 'all' && scope === 'all' && !projectId ? 'active' : ''}`} onClick={() => navigate('all')}><Grid2X2 size={18} /><span>All resources</span><span className="nav-count">{activeItems.length}</span></button>
        {kinds.map(value => { const Icon = icons[value]; return <button key={value} className={`nav-item ${view === 'library' && kind === value && !projectId ? 'active' : ''}`} onClick={() => navigate(value)}><Icon size={18} /><span>{labels[value]}</span><span className="nav-count">{activeItems.filter(item => item.kind === value).length}</span></button>; })}
      </nav>
      <div className="nav-label">SCOPES</div>
      <nav aria-label="Scopes">
        <button className={`nav-item ${view === 'library' && scope === 'global' ? 'active' : ''}`} onClick={() => navigate('all', 'global')}><Globe2 size={18} /><span>Global</span><span className="scope-dot" /></button>
        <button className={`nav-item ${view === 'library' && scope === 'extension' ? 'active' : ''}`} onClick={() => navigate('all', 'extension')}><Puzzle size={18} /><span>Extensions</span></button>
        <button className={`nav-item ${view === 'library' && scope === 'custom' ? 'active' : ''}`} onClick={() => navigate('all', 'custom')}><FolderOpen size={18} /><span>Custom sources</span></button>
      </nav>
      <div className="nav-label project-heading">PROJECTS<button className="icon-button" title="Connect project" onClick={() => openModal('project')}><Plus size={15} /></button></div>
      <nav className="project-nav" aria-label="Projects">
        {catalog?.projects.map(value => <button key={value.id} title={value.path} className={`nav-item ${view === 'library' && projectId === value.id ? 'active' : ''}`} onClick={() => navigate('all', 'project', value.id)}><Folder size={17} /><span>{value.name}{value.isWorktree && <small className="worktree-label">Worktree</small>}</span><span className="nav-count">{activeItems.filter(item => item.projectId === value.id).length}</span></button>)}
        <button className="nav-item add-project" onClick={() => openModal('project')}><Plus size={17} /><span>Connect project</span></button>
      </nav>
      <div className="sidebar-bottom">
        <button className={`nav-item ${view === 'sources' ? 'active' : ''}`} onClick={openSources}><Settings2 size={18} /><span>Manage sources</span></button>
        <div className="local-status"><span className="status-light" /><span>Everything stays local<small>Connected to this device</small></span><ShieldCheck size={17} /></div>
      </div>
    </aside>

    <div className="app-body">
      <header className="topbar">
        <div className="breadcrumbs"><button className="icon-button mobile-menu" title="Open navigation" onClick={() => setMobileNav(true)}><Menu size={21} /></button><Layers3 size={17} /><span>Workspace</span><ChevronRight size={14} /><strong>{view === 'sources' ? 'Sources' : 'Library'}</strong></div>
        <div className="topbar-actions"><span className="local-badge"><span className="status-light" />Local only</span><ThemeControl /><span className="topbar-divider" /><button className="icon-button" title="Refresh from disk" disabled={loading || busy} onClick={() => void refresh()}><RefreshCw size={17} className={loading ? 'spin' : ''} /></button><button className="avatar" title="Manage local workspace" onClick={openSources}>ME</button></div>
      </header>
      {error && <div className="error-banner" role="alert"><CircleAlert size={18} /><span>{error}</span><button className="icon-button" title="Dismiss error" onClick={() => setError('')}><X size={17} /></button></div>}
      <div className={`workspace-layout ${selected ? 'with-inspector' : ''}`}>
        <main className="main-pane">
          {view === 'library' ? <>
            <section className="library-heading">
              <div className="heading-copy"><div className="eyebrow"><span /> A LITTLE ORDER. A LOT OF POSSIBILITY.</div><h1>{title}</h1><p>{project ? project.path : <>{activeItems.length} resources <span className="middle-dot">/</span> {catalog?.projects.length || 0} connected {(catalog?.projects.length || 0) === 1 ? 'project' : 'projects'} <span className="middle-dot">/</span> One workspace</>}</p></div>
              <button className="button primary new-resource" onClick={() => openModal('create')} disabled={!catalog}><Plus size={17} />New resource</button>
            </section>
            <section className="stats-band" aria-label="Resource counts">{kinds.map(value => <button key={value} className={`stat ${kind === value ? 'selected' : ''}`} onClick={() => { setKind(kind === value ? 'all' : value); }}><TypeIcon kind={value} /><span className="stat-value">{activeItems.filter(item => item.kind === value && (scope === 'all' || item.scope === scope) && (!projectId || item.projectId === projectId)).length}<span>{labels[value]}</span></span><ArrowUpRight size={15} className="stat-arrow" /></button>)}</section>
            <div className="library-tabs"><div role="tablist" aria-label="Resource state">{(['all', 'pinned', 'archived'] as const).map(value => <button role="tab" aria-selected={tab === value} key={value} className={tab === value ? 'active' : ''} onClick={() => setTab(value)}>{value === 'pinned' && <Pin size={14} />}{value === 'archived' && <Archive size={14} />}{value === 'all' ? 'All resources' : value === 'pinned' ? 'Pinned' : 'Archived'}{value === 'all' && <span>{scopedCount}</span>}</button>)}</div><span className="scan-time">{loading ? 'Syncing...' : 'Synced with disk'}<span className="status-light" /></span></div>
            <div className="filter-toolbar">
              <label className="search-input"><Search size={18} /><input aria-label="Search resources" placeholder="Search your resources..." value={query} onChange={event => setQuery(event.target.value)} />{query && <button className="icon-button" title="Clear search" onClick={() => setQuery('')}><X size={15} /></button>}</label>
              <label className="select-control"><SlidersHorizontal size={15} /><select aria-label="Filter by scope" value={scope} onChange={event => { setScope(event.target.value); setProjectId(null); setProjectFolder(''); }}><option value="all">All scopes</option><option value="global">Global</option><option value="project">Projects</option><option value="extension">Extensions</option><option value="custom">Custom sources</option></select></label>
              <div className="layout-toggle" aria-label="Layout"><button className={layout === 'grid' ? 'active' : ''} title="Grid view" aria-pressed={layout === 'grid'} onClick={() => setLayout('grid')}><Grid2X2 size={17} /></button><button className={layout === 'list' ? 'active' : ''} title="List view" aria-pressed={layout === 'list'} onClick={() => setLayout('list')}><List size={18} /></button></div>
            </div>
            <div className="project-filters">
              <label className="cleanup-toggle"><input type="checkbox" checked={copiesOnly} onChange={event => setCopiesOnly(event.target.checked)} />Exact copies only</label>
              <label className="cleanup-toggle"><input type="checkbox" checked={includeWorktrees} onChange={event => setIncludeWorktrees(event.target.checked)} />Include worktrees</label>
              <label><span>Project</span><select aria-label="Filter by project" value={projectId || ''} onChange={event => { const next = event.target.value; if (!allowLeave()) return; setProjectId(next || null); setScope(next ? 'project' : 'all'); setProjectFolder(''); setSelectedId(null); setEditing(false); }}><option value="">All projects & global</option>{catalog?.projects.map(value => <option key={value.id} value={value.id}>{value.name} ({activeItems.filter(item => item.projectId === value.id).length})</option>)}</select></label>
              {projectId && <label><span>Folder</span><select aria-label="Filter by project folder" value={projectFolder} onChange={event => setProjectFolder(event.target.value)}><option value="">Entire project hierarchy</option>{projectFolders.map(value => <option key={value} value={value}>{value === '.' ? 'Project root' : value}</option>)}</select></label>}
            </div>
            <div className="results-heading"><span><strong>{filtered.length}</strong> {filtered.length === 1 ? 'resource' : 'resources'}{query && <> matching <strong>"{query}"</strong></>}</span><label>Sort by <select aria-label="Sort resources" value={sort} onChange={event => setSort(event.target.value)}><option value="name">Name</option><option value="modified">Last modified</option></select></label></div>
            {loading && !catalog ? <div className="empty-state"><LoaderCircle className="spin" size={27} /><h2>Reading your workspace</h2></div> : !catalog ? <div className="empty-state"><CircleAlert size={29} /><h2>Could not load the library</h2><button className="button" onClick={() => void refresh()}><RefreshCw size={16} />Try again</button></div> : filtered.length === 0 ? <div className="empty-state"><span className="empty-icon">{query ? <Search size={30} /> : tab === 'archived' ? <Archive size={30} /> : tab === 'pinned' ? <Pin size={30} /> : <FolderOpen size={30} />}</span><h2>{query ? 'No matching resources' : tab === 'pinned' ? 'No pinned resources yet' : tab === 'archived' ? 'No archived resources' : 'A fresh corner of your workspace'}</h2><p>{query ? 'Try a different name, description, or file path.' : project ? project.path : 'Nothing here yet.'}</p>{tab === 'all' && !query && <button className="button" onClick={() => openModal('create')}><Plus size={16} />Create a resource</button>}{query && <button className="button" onClick={() => { setQuery(''); setKind('all'); setScope('all'); setProjectId(null); }}>Clear filters</button>}</div> :
              <div className={`resource-${layout}`} aria-label="Resources">{filtered.map(item => <article className={`resource-card ${selectedId === item.id ? 'is-selected' : ''} ${item.archived ? 'is-archived' : ''}`} key={item.id}>
                <button className="resource-open" onClick={() => select(item)} aria-label={`Preview ${item.name}`}>
                  <div className="card-top"><TypeIcon kind={item.kind} /><span className={`kind-label ${item.kind}`}>{item.kind}</span>{item.issue && <CircleAlert size={15} className="warning-icon" aria-label="Frontmatter issue" />}</div>
                  <div className="card-copy"><h3 title={item.name}>{item.name}</h3><p>{item.description || item.body.replace(/[#*`]/g, '').trim().slice(0, 150) || 'No description'}</p></div>
                  {(item.duplicateIds.length > 0 || item.isWorktree) && <div className="resource-flags">{item.isWorktree && <span>Worktree</span>}{item.duplicateIds.length > 0 && <span><Copy size={11} />{item.duplicateIds.length + 1} exact copies</span>}</div>}
                  {item.projectRelativePath && <div className="project-resource-path" title={item.projectRelativePath}><FileCode2 size={12} /><span>{item.projectRelativePath}</span></div>}
                  <div className="card-footer"><span className={`scope-chip ${item.scope}`} title={item.path}>{item.scope === 'global' ? <Globe2 size={12} /> : item.scope === 'extension' ? <Puzzle size={12} /> : <Folder size={12} />}{projectName(item)}</span><span className="card-date">{formatDate(item.modified)}</span></div>
                </button>
                <button className={`pin-button icon-button ${pins.includes(item.id) ? 'is-pinned' : ''}`} title={pins.includes(item.id) ? `Unpin ${item.name}` : `Pin ${item.name}`} aria-pressed={pins.includes(item.id)} onClick={() => togglePin(item.id)}><Pin size={15} /></button>
              </article>)}</div>}
            <footer className="library-footer"><span><ShieldCheck size={14} />On your machine. Under your control.</span><button onClick={openSources}>{catalog?.sources.filter(source => source.available).length || 0} connected sources<ArrowRight size={14} /></button></footer>
          </> : <>
            <section className="library-heading"><div className="heading-copy"><div className="eyebrow"><span /> CONNECTED TO YOUR WORKSPACE</div><h1>Sources & projects</h1><p>{catalog?.sources.filter(source => source.available).length || 0} available sources across your local environment</p></div><button className="button primary" onClick={() => openModal('project')}><Plus size={16} />Connect project</button></section>
            <section className="source-section"><div className="section-heading"><h2>Projects <span>{catalog?.projects.length || 0}</span></h2></div><div className="project-list">{catalog?.projects.map(value => <div className="project-row" key={value.id}><span className="folder-icon"><Folder size={22} /></span><button className="project-link" onClick={() => navigate('all', 'project', value.id)}><strong>{value.name}</strong><span>{value.path}</span></button><span className="resource-total">{activeItems.filter(item => item.projectId === value.id).length} resources</span><button className="icon-button" title={`Disconnect ${value.name}`} disabled={busy} onClick={() => void disconnect(value.id)}><Unplug size={17} /></button></div>)}</div></section>
            <section className="source-section"><div className="section-heading"><h2>Discovery locations</h2><button className="button small-button" onClick={() => openModal('source')}><Plus size={15} />Add source</button></div><label className="checkbox-label"><input type="checkbox" checked={showMissing} onChange={event => setShowMissing(event.target.checked)} />Include locations not yet created</label><div className="source-list">{catalog?.sources.filter(source => showMissing || source.available).map(source => <div className="source-row" key={source.id}><span className={`source-symbol ${source.scope}`}>{source.scope === 'global' ? <Globe2 size={18} /> : source.scope === 'extension' ? <Puzzle size={18} /> : <Folder size={18} />}</span><div className="source-copy"><strong>{source.name}</strong><span title={source.path}>{source.path}</span></div><span className="source-access">{source.readonly ? 'Read only' : 'Editable'}</span><span className={`source-state ${source.available ? '' : 'missing'}`}>{source.available ? `${source.count} files` : 'Not created'}</span><button className="icon-button" title="Copy source path" onClick={() => void copy(source.path)}><Copy size={15} /></button>{source.custom && <button className="icon-button" title={`Disconnect source ${source.name}`} disabled={busy} onClick={() => void disconnectSource(source.id)}><Unplug size={16} /></button>}</div>)}</div></section>
            {!!catalog?.warnings.length && <section className="source-section"><h2 className="warning-heading"><CircleAlert size={18} />Discovery notices ({catalog.warnings.length})</h2><ul className="warnings">{catalog.warnings.map((warning, index) => <li key={index}>{warning}</li>)}</ul></section>}
          </>}
        </main>

        {selected && <>
          <button className="inspector-backdrop" aria-label="Close preview" onClick={closeInspector} />
          <aside className="inspector" aria-label="Resource preview">
            <div className="inspector-toolbar"><span><span className="status-light" />{selected.archived ? 'Archived file' : 'Resource details'}</span><div><button className={`icon-button ${pins.includes(selected.id) ? 'is-pinned' : ''}`} title="Pin resource" aria-pressed={pins.includes(selected.id)} onClick={() => togglePin(selected.id)}><Pin size={16} /></button><button className="icon-button" title="Close preview" disabled={busy} onClick={closeInspector}><PanelLeftClose size={18} /></button></div></div>
            <div className="inspector-scroll">
              <div className="inspector-heading"><TypeIcon kind={selected.kind} /><span className="detail-kind">{scopeLabels[selected.scope]} {selected.kind}</span><h2>{selected.name}</h2><p>{selected.description || 'No description'}</p><div className="detail-badges"><span className={`scope-chip ${selected.scope}`}>{selected.scope === 'global' ? <Globe2 size={12} /> : <Folder size={12} />}{projectName(selected)}</span>{selected.readonly && <span className="readonly-badge"><ShieldCheck size={12} />Read only</span>}{selected.archived && <span className="readonly-badge"><Archive size={12} />Archived</span>}</div></div>
              <div className="file-location"><FileCode2 size={17} /><span title={selected.path}>{selected.path}</span><button className="icon-button" title="Copy file path" onClick={() => void copy(selected.path)}><Copy size={14} /></button></div>
              {selected.issue && <div className="detail-warning"><CircleAlert size={16} />{selected.issue}</div>}
              {selected.duplicateIds.length > 0 && <section className="copy-locations" aria-label="Exact copies"><h3>Identical content elsewhere</h3>{catalog?.items.filter(item => selected.duplicateIds.includes(item.id)).map(item => <button key={item.id} onClick={() => select(item)}><Copy size={13} /><span>{projectName(item)}<small>{item.projectRelativePath || item.path}</small></span></button>)}</section>}
              <div className="preview-tabs"><div role="tablist" aria-label="Preview mode"><button role="tab" aria-selected={preview === 'overview'} className={preview === 'overview' ? 'active' : ''} onClick={() => setPreview('overview')}>Overview</button><button role="tab" aria-selected={preview === 'source'} className={preview === 'source' ? 'active' : ''} onClick={() => setPreview('source')}><Code2 size={14} />Source{dirty && <span className="dirty-dot" />}</button></div>{!editing && !selected.readonly && !selected.archived && <button className="edit-button" onClick={() => { setDraft(selected.content); setOriginal(selected.content); setVersion(selected.version); setEditing(true); setPreview('source'); }}><FileCode2 size={14} />Edit file</button>}</div>
              {preview === 'source' ? <div className="source-preview">{editing ? <textarea aria-label="Edit resource source" className="code-editor" value={draft} onChange={event => setDraft(event.target.value)} spellCheck={false} disabled={busy} /> : <pre><code>{selected.content}</code></pre>}</div> : <>
                {(selected.model || selected.tools.length > 0) && <div className="metadata">{selected.model && <div><span>MODEL</span><strong>{selected.model}</strong></div>}{selected.tools.length > 0 && <div><span>TOOLS</span><div className="tool-tags">{selected.tools.map((tool, index) => <code key={index}>{tool}</code>)}</div></div>}</div>}
                <div className="markdown-body"><Markdown components={{ a: props => <a {...props} target="_blank" rel="noreferrer" />, img: ({ alt }) => <span className="image-reference">[Image: {alt || 'embedded image'}]</span> }}>{editing ? draft.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n/, '') : selected.body}</Markdown></div>
              </>}
              <div className="file-meta"><span>Last modified</span><time>{new Date(selected.modified).toLocaleString()}</time></div>
            </div>
            <div className="inspector-footer">{editing ? <><button className="button" disabled={busy} onClick={() => { if (allowLeave()) { setEditing(false); setDraft(original); } }}>Cancel</button><span className="unsaved-label">{dirty ? 'Unsaved changes' : 'No changes'}</span><button className="button primary" disabled={busy || !dirty} onClick={() => void save()}>{busy ? <LoaderCircle className="spin" size={15} /> : <Check size={15} />}Save</button></> : <><a className="button vscode-button" href={`vscode://file/${encodeURI(selected.path.replaceAll('\\', '/'))}`}><Code2 size={16} />Open in VS Code<ArrowUpRight size={14} /></a><button className="icon-button" title="Copy file content" onClick={() => void copy(selected.content)}><Copy size={17} /></button><button className="icon-button" title="Download file" onClick={() => download(selected)}><ArrowDownToLine size={17} /></button>{!selected.readonly && <button className="icon-button" title={selected.archived ? 'Restore file' : 'Archive file'} onClick={() => openModal('archive')}>{selected.archived ? <RefreshCw size={17} /> : <Archive size={17} />}</button>}</>}</div>
          </aside>
        </>}
      </div>
    </div>
    {toast && <div className="toast" role="status"><span><Check size={15} /></span>{toast}<button className="icon-button" title="Dismiss notification" onClick={() => setToast('')}><X size={14} /></button></div>}
    {(modal === 'project' || modal === 'source') && <Modal title={modal === 'project' ? 'Connect a project' : 'Add a source folder'} close={() => setModal(null)} busy={busy}><form onSubmit={event => void submitFolder(event)}><label className="form-label">{modal === 'project' ? 'Project folder' : 'Agents or skills folder'}<input autoFocus required value={folder} placeholder="C:\Projects\my-project" onChange={event => setFolder(event.target.value)} /></label>{formError && <p className="form-error" role="alert">{formError}</p>}<div className="modal-actions"><button type="button" className="button" onClick={() => setModal(null)} disabled={busy}>Cancel</button><button className="button primary" disabled={busy || !folder.trim()}>{busy ? <LoaderCircle className="spin" size={16} /> : <FolderOpen size={16} />}Connect folder</button></div></form></Modal>}
    {modal === 'create' && <Modal title="New resource" close={() => setModal(null)} busy={busy}><form onSubmit={event => void createItem(event)}><label className="form-label">Resource type<select value={newKind} onChange={event => { const value = event.target.value as Kind; setNewKind(value); setNewSource(creationSources(value)[0]?.id || ''); }}>{kinds.map(value => <option key={value} value={value}>{labels[value].slice(0, -1)}</option>)}</select></label><label className="form-label">Name<input required autoFocus pattern="[a-z0-9]+(-[a-z0-9]+)*" maxLength={80} placeholder="code-reviewer" value={newName} onChange={event => setNewName(event.target.value)} /></label><label className="form-label">Description<textarea required maxLength={2000} rows={3} placeholder="Use when reviewing code for correctness and maintainability." value={newDescription} onChange={event => setNewDescription(event.target.value)} /></label><label className="form-label">Location<select required value={newSource} onChange={event => setNewSource(event.target.value)}><option value="" disabled>Select a location</option>{creationSources(newKind).map(source => <option key={source.id} value={source.id}>{source.scope === 'project' ? 'Project' : 'Global'} · {source.name}</option>)}</select></label>{newSource && <div className="destination-path"><Folder size={14} />{catalog?.sources.find(source => source.id === newSource)?.path}</div>}{formError && <p className="form-error" role="alert">{formError}</p>}<div className="modal-actions"><button type="button" className="button" disabled={busy} onClick={() => setModal(null)}>Cancel</button><button className="button primary" disabled={busy || !newSource}>{busy ? <LoaderCircle className="spin" size={16} /> : <Plus size={16} />}Create {newKind}</button></div></form></Modal>}
    {modal === 'archive' && selected && <Modal title={selected.archived ? 'Restore resource?' : 'Archive resource?'} close={() => setModal(null)} busy={busy}><p className="confirm-copy"><strong>{selected.name}</strong>{selected.archived ? ' will return to its original filename.' : ' will be renamed with a .archived suffix. You can restore it from the Archived tab.'}</p>{formError && <p className="form-error" role="alert">{formError}</p>}<div className="modal-actions"><button className="button" disabled={busy} onClick={() => setModal(null)}>Cancel</button><button className="button primary" disabled={busy} onClick={() => void archive()}>{busy ? <LoaderCircle className="spin" size={16} /> : <Archive size={16} />}{selected.archived ? 'Restore' : 'Archive'} resource</button></div></Modal>}
  </div>;
}