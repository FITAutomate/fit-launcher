import React from "react";
import { Icon, type IconName } from "./icons";
import { hidePopover } from "./ui";
import markLight from "../../resources/identity/header-mark-light.svg";
import markDark from "../../resources/identity/header-mark-dark.svg";

export const PAGES = ["Launch", "Discovered", "Ports"] as const;
export type Page = (typeof PAGES)[number];
const pageIcons: Record<Page, IconName> = {
  Launch: "launch",
  Discovered: "discovered",
  Ports: "ports",
};

/**
 * Icons only until the pointer or the keyboard focus is in the bar; then each
 * shows its word. styles.css opens it from :hover and :focus-visible, so its
 * open state is the browser's and nothing is kept for it.
 */
function IconButton({
  icon,
  name,
  word = name,
  current,
  pressed,
  onClick,
  children,
}: {
  icon: IconName;
  name: string;
  word?: string;
  current?: boolean;
  /** A toggle: the screen reader hears pressed or not pressed. */
  pressed?: boolean;
  onClick: () => void;
  children?: React.ReactNode;
}) {
  return (
    <button
      className="icon-button"
      aria-label={name}
      title={name}
      aria-current={current ? "page" : undefined}
      aria-pressed={pressed}
      onClick={onClick}
    >
      <Icon name={icon} />
      <span className="icon-word">
        {word}
        {children}
      </span>
    </button>
  );
}

export default function Header(props: {
  page: Page;
  onPage: (page: Page) => void;
  count: number;
  query: string;
  onQuery: (query: string) => void;
  onAddShortcut: () => void;
  onAddDirectory: () => void;
  onGuide: () => void;
  onSettings: () => void;
  onFeedback: () => void;
  /** Whether the window is kept on top, as main reports it. */
  pinned: boolean;
  onPin: () => void;
  /**
   * Where Launch paints its board tools. In a narrow window it is the popover
   * behind More; styles.css decides which, from the width of the window.
   */
  toolsSlot: (element: HTMLDivElement | null) => void;
}) {
  const addId = React.useId();
  const moreId = React.useId();
  return (
    <header className="app-header">
      <div className="header-row">
        <div className="brand">
          {/* styles.css shows the mark of the theme in use. */}
          <span className="brand-icon" aria-hidden="true">
            <img
              className="brand-mark brand-mark-light"
              src={markLight}
              alt=""
            />
            <img className="brand-mark brand-mark-dark" src={markDark} alt="" />
          </span>
          <h1>Launchpad</h1>
        </div>
        <input
          className="search"
          aria-label="Search"
          placeholder={"Search " + props.page.toLowerCase() + "…"}
          value={props.query}
          onChange={(event) => props.onQuery(event.target.value)}
        />
        <button className="more-button" popoverTarget={moreId}>
          More
        </button>
        <div
          id={moreId}
          popover="auto"
          className="header-tools"
          ref={props.toolsSlot}
        />
        <button className="primary add-button" popoverTarget={addId}>
          + Add
        </button>
        <div id={addId} popover="auto" className="add-menu">
          <button
            onClick={(event) => {
              hidePopover(event);
              props.onAddShortcut();
            }}
          >
            Add shortcut
          </button>
          <button
            onClick={(event) => {
              hidePopover(event);
              props.onAddDirectory();
            }}
          >
            Add directory
          </button>
        </div>
      </div>
      <div className="icon-bar-row">
        <nav className="icon-bar" aria-label="Main navigation">
          <div className="icon-group">
            {PAGES.map((name) => (
              <IconButton
                key={name}
                icon={pageIcons[name]}
                name={name}
                current={props.page === name}
                onClick={() => props.onPage(name)}
              >
                {name === "Launch" && (
                  <small className="icon-count">{props.count}</small>
                )}
              </IconButton>
            ))}
            <IconButton
              icon="guide"
              name="Get a project from GitHub"
              word="Get a project"
              onClick={props.onGuide}
            />
          </div>
          <div className="icon-group">
            <IconButton
              icon={props.pinned ? "pinned" : "pin"}
              name="Keep on top"
              word="On top"
              pressed={props.pinned}
              onClick={props.onPin}
            />
            <IconButton
              icon="settings"
              name="Settings"
              onClick={props.onSettings}
            />
            <IconButton
              icon="feedback"
              name="Send feedback"
              onClick={props.onFeedback}
            />
          </div>
        </nav>
      </div>
    </header>
  );
}
