import { useEffect } from 'react';
import { useTranslation } from 'react-i18next';
import LogoMark from '../LogoMark.jsx';
import LangSwitch from '../i18n/LangSwitch.jsx';
import Footer from '../Footer.jsx';
import { POSTS, postBySlug } from './posts.js';
import './news.css';

export function formatDate(iso, lang) {
  return new Date(`${iso}T12:00:00`).toLocaleDateString(lang === 'it' ? 'it-IT' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
}

export function PostCard({ post }) {
  const { i18n } = useTranslation();
  return (
    <a className="post-card" href={`/news/${post.slug}`}>
      <span className="post-card__img"><img src={post.cover} alt="" loading="lazy" /></span>
      <span className="post-card__body">
        <time dateTime={post.date}>{formatDate(post.date, i18n.language)}</time>
        <strong lang={post.lang}>{post.title}</strong>
        <span className="post-card__excerpt" lang={post.lang}>{post.excerpt}</span>
      </span>
    </a>
  );
}

function NewsHeader() {
  const { t } = useTranslation();
  return (
    <header className="news-head" id="top">
      <a className="logo" href="/" aria-label={t('news.home')}><LogoMark /></a>
      <nav>
        <a href="/">{t('news.home')}</a>
        <a href="/news" aria-current={location.pathname === '/news' ? 'page' : undefined}>{t('nav.news')}</a>
      </nav>
      <div className="nav__actions">
        <LangSwitch />
        <a className="nav__signin" href="/login">{t('nav.signIn')}</a>
      </div>
    </header>
  );
}

function usePageSetup(title, description) {
  useEffect(() => {
    document.documentElement.classList.add('news-page');
    document.title = title;
    const meta = document.querySelector('meta[name="description"]');
    const prev = meta?.getAttribute('content');
    if (meta && description) meta.setAttribute('content', description);
    return () => {
      document.documentElement.classList.remove('news-page');
      if (meta && prev) meta.setAttribute('content', prev);
    };
  }, [title, description]);
}

export function NewsList() {
  const { t } = useTranslation();
  usePageSetup(`${t('nav.news')} | Yotta`, t('news.lede'));
  return (
    <>
      <NewsHeader />
      <main className="news">
        <div className="news__intro">
          <p className="eyebrow">{t('news.eyebrow')}</p>
          <h1 className="display">{t('nav.news')}<span className="news__dot">.</span></h1>
          <p className="muted">{t('news.lede')}</p>
        </div>
        <div className="post-grid">
          {POSTS.map((p) => <PostCard key={p.slug} post={p} />)}
        </div>
      </main>
      <Footer />
    </>
  );
}

export function NewsPost({ slug }) {
  const { t, i18n } = useTranslation();
  const post = postBySlug(slug);
  usePageSetup(post ? `${post.title} | Yotta` : `${t('news.notFound')} | Yotta`, post?.excerpt);
  useEffect(() => { window.scrollTo(0, 0); }, [slug]);

  if (!post) {
    return (
      <>
        <NewsHeader />
        <main className="news article">
          <h1 className="article__title">{t('news.notFound')}</h1>
          <p><a className="btn" href="/news">{t('news.back')}</a></p>
        </main>
        <Footer />
      </>
    );
  }

  const others = POSTS.filter((p) => p.slug !== slug);
  return (
    <>
      <NewsHeader />
      <main className="news">
        <article className="article" lang={post.lang}>
          <a className="article__back" href="/news">← {t('news.back')}</a>
          <time dateTime={post.date}>{formatDate(post.date, i18n.language)}</time>
          <h1 className="article__title">{post.title}</h1>
          <img className="article__cover" src={post.cover} alt="" />
          <div className="article__body">
            {post.body.map((b, i) => {
              if (b.ul) return <ul key={i}>{b.ul.map((li) => <li key={li}>{li}</li>)}</ul>;
              if (b.cta) return (
                <p key={i} className="article__cta">
                  {b.cta} <a href="mailto:b2b@yott4.com">b2b@yott4.com</a>
                </p>
              );
              return <p key={i} className={b.small ? 'article__small' : undefined}>{b.p}</p>;
            })}
          </div>
          {post.tags?.length > 0 && (
            <ul className="article__tags">{post.tags.map((tag) => <li key={tag}>#{tag}</li>)}</ul>
          )}
        </article>
        {others.length > 0 && (
          <section className="news__more">
            <h2>{t('news.more')}</h2>
            <div className="post-grid">{others.map((p) => <PostCard key={p.slug} post={p} />)}</div>
          </section>
        )}
      </main>
      <Footer />
    </>
  );
}
