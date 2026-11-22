// Material Symbols (Apache-2.0), the icon set Google Meet uses, inlined as SVG at build time.
import add from '@material-symbols/svg-400/rounded/add.svg?raw'
import addPhoto from '@material-symbols/svg-400/rounded/add_photo_alternate.svg?raw'
import arrowDropDown from '@material-symbols/svg-400/rounded/arrow_drop_down.svg?raw'
import check from '@material-symbols/svg-400/rounded/check.svg?raw'
import close from '@material-symbols/svg-400/rounded/close.svg?raw'
import code from '@material-symbols/svg-400/rounded/code.svg?raw'
import dataObject from '@material-symbols/svg-400/rounded/data_object.svg?raw'
import formatBold from '@material-symbols/svg-400/rounded/format_bold.svg?raw'
import formatColorText from '@material-symbols/svg-400/rounded/format_color_text.svg?raw'
import formatItalic from '@material-symbols/svg-400/rounded/format_italic.svg?raw'
import formatListBulleted from '@material-symbols/svg-400/rounded/format_list_bulleted.svg?raw'
import formatListNumbered from '@material-symbols/svg-400/rounded/format_list_numbered.svg?raw'
import formatUnderlined from '@material-symbols/svg-400/rounded/format_underlined.svg?raw'
import functions from '@material-symbols/svg-400/rounded/functions.svg?raw'
import highlighter from '@material-symbols/svg-400/rounded/format_ink_highlighter.svg?raw'
import home from '@material-symbols/svg-400/rounded/home.svg?raw'
import keyboardArrowDown from '@material-symbols/svg-400/rounded/keyboard_arrow_down.svg?raw'
import draw from '@material-symbols/svg-400/rounded/draw.svg?raw'
import notes from '@material-symbols/svg-400/rounded/notes.svg?raw'
import pdf from '@material-symbols/svg-400/rounded/picture_as_pdf.svg?raw'
import collapseLeft from '@material-symbols/svg-400/rounded/keyboard_double_arrow_left.svg?raw'
import expandRight from '@material-symbols/svg-400/rounded/keyboard_double_arrow_right.svg?raw'
import library from '@material-symbols/svg-400/rounded/book_2.svg?raw'
import lightbulb from '@material-symbols/svg-400/rounded/lightbulb.svg?raw'
import replay from '@material-symbols/svg-400/rounded/replay.svg?raw'
import moreHoriz from '@material-symbols/svg-400/rounded/more_horiz.svg?raw'
import rateReview from '@material-symbols/svg-400/rounded/rate_review.svg?raw'
import redo from '@material-symbols/svg-400/rounded/redo.svg?raw'
import star from '@material-symbols/svg-400/rounded/star.svg?raw'
import starFill from '@material-symbols/svg-400/rounded/star-fill.svg?raw'
import strikethrough from '@material-symbols/svg-400/rounded/strikethrough_s.svg?raw'
import table from '@material-symbols/svg-400/rounded/table.svg?raw'
import undo from '@material-symbols/svg-400/rounded/undo.svg?raw'
import visibility from '@material-symbols/svg-400/rounded/visibility.svg?raw'
import keyboard from '@material-symbols/svg-400/rounded/keyboard.svg?raw'
// Whiteboard tools
import arrowSelector from '@material-symbols/svg-400/rounded/arrow_selector_tool.svg?raw'
import panTool from '@material-symbols/svg-400/rounded/pan_tool.svg?raw'
import square from '@material-symbols/svg-400/rounded/crop_square.svg?raw'
import circle from '@material-symbols/svg-400/rounded/circle.svg?raw'
import northEast from '@material-symbols/svg-400/rounded/north_east.svg?raw'
import line from '@material-symbols/svg-400/rounded/pen_size_2.svg?raw'
import stylus from '@material-symbols/svg-400/rounded/stylus.svg?raw'
import title from '@material-symbols/svg-400/rounded/title.svg?raw'
import image from '@material-symbols/svg-400/rounded/image.svg?raw'
import eraser from '@material-symbols/svg-400/rounded/ink_eraser.svg?raw'
import laser from '@material-symbols/svg-400/rounded/stylus_laser_pointer.svg?raw'
import lock from '@material-symbols/svg-400/rounded/lock.svg?raw'
import lockOpen from '@material-symbols/svg-400/rounded/lock_open.svg?raw'
// PDF pages
import chevronLeft from '@material-symbols/svg-400/rounded/chevron_left.svg?raw'
import chevronRight from '@material-symbols/svg-400/rounded/chevron_right.svg?raw'
import fitWidth from '@material-symbols/svg-400/rounded/fit_width.svg?raw'
import fitPage from '@material-symbols/svg-400/rounded/fit_page.svg?raw'
import inkHighlighter from '@material-symbols/svg-400/rounded/ink_highlighter.svg?raw'
import addComment from '@material-symbols/svg-400/rounded/add_comment.svg?raw'
import contentCopy from '@material-symbols/svg-400/rounded/content_copy.svg?raw'
import download from '@material-symbols/svg-400/rounded/download.svg?raw'
import deleteIcon from '@material-symbols/svg-400/rounded/delete.svg?raw'
import zoomIn from '@material-symbols/svg-400/rounded/zoom_in.svg?raw'
import zoomOut from '@material-symbols/svg-400/rounded/zoom_out.svg?raw'
import horizontalRule from '@material-symbols/svg-400/rounded/horizontal_rule.svg?raw'
// Assistant
import stars from '@material-symbols/svg-400/rounded/stars_2.svg?raw'
// ChatGPT logo (OpenAI's Sign in with ChatGPT asset), filled with currentColor.
import chatgpt from '../assistant/chatgpt-logo.svg?raw'
import send from '@material-symbols/svg-400/rounded/send.svg?raw'
import stop from '@material-symbols/svg-400/rounded/stop.svg?raw'

const ICONS = {
  add, addPhoto, arrowDropDown, check, close, code, dataObject, formatBold, formatColorText, formatItalic, formatListBulleted,
  formatListNumbered, formatUnderlined, functions, highlighter, home, keyboardArrowDown, collapseLeft, expandRight,
  library, lightbulb, replay, moreHoriz, rateReview, draw, notes, pdf, redo, star, starFill, strikethrough, table, undo, visibility, keyboard,
  arrowSelector, panTool, square, circle, northEast, line, stylus, title, image, eraser, laser, lock, lockOpen,
  chevronLeft, chevronRight, fitWidth, fitPage, inkHighlighter, addComment, contentCopy, download, delete: deleteIcon, zoomIn, zoomOut, horizontalRule,
  stars, send, stop, chatgpt,
}
export type IconName = keyof typeof ICONS

/** Decorative icon; give the surrounding control its accessible name. */
export function Icon({ name, size = 20, className = '' }: { name: IconName; size?: number; className?: string }) {
  return <span className={`lc-icon ${className}`} style={{ width: size, height: size }} aria-hidden="true" dangerouslySetInnerHTML={{ __html: ICONS[name] }} />
}
