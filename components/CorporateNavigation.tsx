'use client';

import { useEffect, useRef, useState } from 'react';
import Image from 'next/image';
import Link from 'next/link';
import { ArrowUpRight, Menu, X } from 'lucide-react';
import ThemeToggle from './ThemeToggle';

const NAV_LINKS = [
  ['Home', '/'],
  ['About', '/about'],
  ['Services', '/services'],
  ['Portfolio', '/portfolio'],
  ['Contact', '/contact'],
] as const;

/** Immersive New Year 2027 experience — visually distinguished with a badge. */
const NEW_YEAR_LINK = ['New Year 2027', '/new-year-2027'] as const;

export default function CorporateNavigation() {
  const [menuOpen, setMenuOpen] = useState(false);
  const dialogRef = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (menuOpen && !dialog.open) dialog.showModal();
    if (!menuOpen && dialog.open) dialog.close();
  }, [menuOpen]);

  useEffect(() => {
    if (!menuOpen) return;
    const originalOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = originalOverflow;
    };
  }, [menuOpen]);

  const closeMenu = () => setMenuOpen(false);

  return (
    <header className="kv-nav" id="top">
      <div className="kv-wrap kv-nav-inner">
        <Link href="/" className="kv-brand" aria-label="KERIFEM DIGITAL VENTURES — home">
          <Image
            className="kv-brand-logo"
            src="/brand/kerifem.webp"
            width={438}
            height={150}
            sizes="(max-width: 760px) 156px, 180px"
            alt="KERIFEM DIGITAL VENTURES"
            priority
          />
        </Link>
        <nav className="kv-desktop-nav" aria-label="Main navigation">
          {NAV_LINKS.map(([label, href]) => (
            <Link key={href} href={href}>
              {label}
            </Link>
          ))}
          <Link key={NEW_YEAR_LINK[1]} href={NEW_YEAR_LINK[1]} className="kv-nav-newyear">
            {NEW_YEAR_LINK[0]}
            <span className="kv-nav-newyear-badge" aria-hidden="true">
              2027
            </span>
          </Link>
        </nav>
        <div className="kv-nav-actions">
          <ThemeToggle />
          <Link className="kv-button" href="/contact">
            Request a Quote <ArrowUpRight size={16} aria-hidden />
          </Link>
        </div>
        <button
          type="button"
          className="kv-mobile-menu-trigger"
          aria-label={menuOpen ? 'Close navigation menu' : 'Open navigation menu'}
          aria-expanded={menuOpen}
          aria-controls="kv-mobile-navigation"
          onClick={() => setMenuOpen((open) => !open)}
        >
          {menuOpen ? <X size={22} aria-hidden /> : <Menu size={22} aria-hidden />}
        </button>
      </div>

      <dialog
        ref={dialogRef}
        id="kv-mobile-navigation"
        className="kv-mobile-menu-dialog"
        aria-labelledby="kv-mobile-navigation-title"
        onCancel={(event) => {
          event.preventDefault();
          closeMenu();
        }}
        onClose={closeMenu}
        onClick={(event) => {
          if (event.target === event.currentTarget) closeMenu();
        }}
      >
        <div className="kv-mobile-menu-panel">
          <div className="kv-mobile-menu-header">
            <Link
              href="/"
              className="kv-brand"
              aria-label="KERIFEM DIGITAL VENTURES — home"
              onClick={closeMenu}
            >
              <Image
                className="kv-brand-logo"
                src="/brand/kerifem.webp"
                width={438}
                height={150}
                sizes="(max-width: 760px) 156px, 180px"
                alt="KERIFEM DIGITAL VENTURES"
              />
            </Link>
            <button
              type="button"
              className="kv-mobile-menu-close"
              aria-label="Close navigation menu"
              onClick={closeMenu}
              autoFocus
            >
              <X size={22} aria-hidden />
            </button>
          </div>
          <div className="kv-mobile-menu-title">
            <p className="kv-label">KERIFEM DIGITAL VENTURES</p>
            <h2 id="kv-mobile-navigation-title">Explore</h2>
          </div>
          <nav className="kv-mobile-menu-links" aria-label="Main navigation">
            {NAV_LINKS.map(([label, href], index) => (
              <Link key={href} href={href} onClick={closeMenu}>
                <span className="kv-mobile-menu-index">0{index + 1}</span>
                <span>{label}</span>
                <ArrowUpRight size={19} aria-hidden />
              </Link>
            ))}
            <Link href={NEW_YEAR_LINK[1]} onClick={closeMenu} className="kv-mobile-menu-newyear">
              <span className="kv-mobile-menu-index">06</span>
              <span>{NEW_YEAR_LINK[0]}</span>
              <span className="kv-nav-newyear-badge" aria-hidden="true">
                2027
              </span>
              <ArrowUpRight size={19} aria-hidden />
            </Link>
          </nav>
          <div className="kv-mobile-menu-actions">
            <ThemeToggle />
            <Link className="kv-button" href="/contact" onClick={closeMenu}>
              Request a Quote <ArrowUpRight size={16} aria-hidden />
            </Link>
          </div>
          <p className="kv-mobile-menu-note">
            Digital solutions. Intelligent systems. Real-world impact.
          </p>
        </div>
      </dialog>
    </header>
  );
}
