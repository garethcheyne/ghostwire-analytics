'use client';
/*
 * A small WYSIWYG editor (Tiptap) for HTML that ends up in emails: headings, emphasis, lists,
 * quotes, links, rules, alignment, a few text colours, images by https URL, and a "Source" view
 * for the raw HTML. It produces HTML only; the server sanitizes whatever it is given, so nothing
 * here is a security boundary.
 */
import { Color, TextStyle } from '@tiptap/extension-text-style';
import Image from '@tiptap/extension-image';
import TextAlign from '@tiptap/extension-text-align';
import { EditorContent, useEditor, useEditorState, type Editor } from '@tiptap/react';
import StarterKit from '@tiptap/starter-kit';
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Bold,
  Code,
  Heading2,
  Heading3,
  ImagePlus,
  Italic,
  Link as LinkIcon,
  List,
  ListOrdered,
  Minus,
  Palette,
  Quote,
  RemoveFormatting,
  Strikethrough,
  Underline,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { Textarea } from '@/components/ui/textarea';
import { Toggle } from '@/components/ui/toggle';
import { cn } from '@/lib/utils';

/** Mid-tone colours that stay readable on a white email and on a dark one. */
export const TEXT_COLORS = [
  { name: 'Blue', value: '#0284c7' },
  { name: 'Violet', value: '#7c3aed' },
  { name: 'Green', value: '#059669' },
  { name: 'Amber', value: '#d97706' },
  { name: 'Red', value: '#e11d48' },
  { name: 'Grey', value: '#64748b' },
];

const isHttpUrl = (value: string) => /^(https?:\/\/|mailto:)/i.test(value);

function ToolbarToggle({
  label,
  pressed,
  onClick,
  disabled,
  children,
}: {
  label: string;
  pressed?: boolean;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <Toggle
      size="sm"
      aria-label={label}
      title={label}
      pressed={!!pressed}
      onPressedChange={onClick}
      disabled={disabled}
    >
      {children}
    </Toggle>
  );
}

function UrlPopover({
  label,
  icon,
  active,
  disabled,
  initial,
  placeholder,
  onApply,
  onRemove,
  httpsOnly,
}: {
  label: string;
  icon: React.ReactNode;
  active?: boolean;
  disabled?: boolean;
  initial?: string;
  placeholder: string;
  onApply: (url: string) => void;
  onRemove?: () => void;
  httpsOnly?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [url, setUrl] = useState('');
  const trimmed = url.trim();
  const valid = httpsOnly ? /^https:\/\//i.test(trimmed) : isHttpUrl(trimmed);

  return (
    <Popover
      open={open}
      onOpenChange={next => {
        setOpen(next);
        if (next) setUrl(initial ?? '');
      }}
    >
      <PopoverTrigger asChild>
        <Toggle size="sm" aria-label={label} title={label} pressed={!!active} disabled={disabled}>
          {icon}
        </Toggle>
      </PopoverTrigger>
      <PopoverContent className="w-80">
        <form
          className="flex flex-col gap-2"
          onSubmit={event => {
            event.preventDefault();
            if (!valid) return;
            onApply(trimmed);
            setOpen(false);
          }}
        >
          <Input
            value={url}
            onChange={event => setUrl(event.target.value)}
            placeholder={placeholder}
            aria-label={label}
            autoFocus
          />
          {trimmed && !valid && (
            <p className="text-xs text-destructive">
              {httpsOnly ? 'Use an https:// address.' : 'Use an http://, https:// or mailto: address.'}
            </p>
          )}
          <div className="flex justify-end gap-2">
            {onRemove && active && (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  onRemove();
                  setOpen(false);
                }}
              >
                Remove
              </Button>
            )}
            <Button type="submit" size="sm" disabled={!valid}>
              Apply
            </Button>
          </div>
        </form>
      </PopoverContent>
    </Popover>
  );
}

function Toolbar({
  editor,
  source,
  onToggleSource,
}: {
  editor: Editor;
  source: boolean;
  onToggleSource: () => void;
}) {
  const state = useEditorState({
    editor,
    selector: ({ editor: e }) => ({
      bold: e.isActive('bold'),
      italic: e.isActive('italic'),
      underline: e.isActive('underline'),
      strike: e.isActive('strike'),
      h2: e.isActive('heading', { level: 2 }),
      h3: e.isActive('heading', { level: 3 }),
      bulletList: e.isActive('bulletList'),
      orderedList: e.isActive('orderedList'),
      blockquote: e.isActive('blockquote'),
      link: e.isActive('link'),
      href: (e.getAttributes('link').href as string | undefined) ?? '',
      left: e.isActive({ textAlign: 'left' }),
      center: e.isActive({ textAlign: 'center' }),
      right: e.isActive({ textAlign: 'right' }),
      color: (e.getAttributes('textStyle').color as string | undefined) ?? '',
    }),
  });

  const chain = () => editor.chain().focus();
  const off = source;

  return (
    <div className="flex flex-wrap items-center gap-0.5 border-b p-1" role="toolbar" aria-label="Formatting">
      <ToolbarToggle label="Heading" pressed={state.h2} disabled={off} onClick={() => chain().toggleHeading({ level: 2 }).run()}>
        <Heading2 />
      </ToolbarToggle>
      <ToolbarToggle label="Subheading" pressed={state.h3} disabled={off} onClick={() => chain().toggleHeading({ level: 3 }).run()}>
        <Heading3 />
      </ToolbarToggle>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ToolbarToggle label="Bold" pressed={state.bold} disabled={off} onClick={() => chain().toggleBold().run()}>
        <Bold />
      </ToolbarToggle>
      <ToolbarToggle label="Italic" pressed={state.italic} disabled={off} onClick={() => chain().toggleItalic().run()}>
        <Italic />
      </ToolbarToggle>
      <ToolbarToggle label="Underline" pressed={state.underline} disabled={off} onClick={() => chain().toggleUnderline().run()}>
        <Underline />
      </ToolbarToggle>
      <ToolbarToggle label="Strikethrough" pressed={state.strike} disabled={off} onClick={() => chain().toggleStrike().run()}>
        <Strikethrough />
      </ToolbarToggle>
      <Popover>
        <PopoverTrigger asChild>
          <Toggle size="sm" aria-label="Text colour" title="Text colour" pressed={!!state.color} disabled={off}>
            <Palette style={state.color ? { color: state.color } : undefined} />
          </Toggle>
        </PopoverTrigger>
        <PopoverContent className="w-auto">
          <div className="flex items-center gap-1.5">
            {TEXT_COLORS.map(color => (
              <button
                key={color.value}
                type="button"
                aria-label={color.name}
                title={color.name}
                className={cn(
                  'size-6 rounded-full border outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50',
                  state.color === color.value && 'ring-2 ring-ring ring-offset-2 ring-offset-background',
                )}
                style={{ backgroundColor: color.value }}
                onClick={() => chain().setColor(color.value).run()}
              />
            ))}
            <Button type="button" variant="ghost" size="sm" onClick={() => chain().unsetColor().run()}>
              Default
            </Button>
          </div>
        </PopoverContent>
      </Popover>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ToolbarToggle label="Bulleted list" pressed={state.bulletList} disabled={off} onClick={() => chain().toggleBulletList().run()}>
        <List />
      </ToolbarToggle>
      <ToolbarToggle label="Numbered list" pressed={state.orderedList} disabled={off} onClick={() => chain().toggleOrderedList().run()}>
        <ListOrdered />
      </ToolbarToggle>
      <ToolbarToggle label="Quote" pressed={state.blockquote} disabled={off} onClick={() => chain().toggleBlockquote().run()}>
        <Quote />
      </ToolbarToggle>
      <ToolbarToggle label="Horizontal rule" disabled={off} onClick={() => chain().setHorizontalRule().run()}>
        <Minus />
      </ToolbarToggle>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <ToolbarToggle label="Align left" pressed={state.left} disabled={off} onClick={() => chain().setTextAlign('left').run()}>
        <AlignLeft />
      </ToolbarToggle>
      <ToolbarToggle label="Align centre" pressed={state.center} disabled={off} onClick={() => chain().setTextAlign('center').run()}>
        <AlignCenter />
      </ToolbarToggle>
      <ToolbarToggle label="Align right" pressed={state.right} disabled={off} onClick={() => chain().setTextAlign('right').run()}>
        <AlignRight />
      </ToolbarToggle>
      <Separator orientation="vertical" className="mx-1 h-5" />
      <UrlPopover
        label="Link"
        icon={<LinkIcon />}
        active={state.link}
        disabled={off}
        initial={state.href}
        placeholder="https://example.com"
        onApply={href => chain().extendMarkRange('link').setLink({ href }).run()}
        onRemove={() => chain().extendMarkRange('link').unsetLink().run()}
      />
      <UrlPopover
        label="Image from URL"
        icon={<ImagePlus />}
        disabled={off}
        placeholder="https://example.com/image.png"
        httpsOnly
        onApply={src => chain().setImage({ src }).run()}
      />
      <ToolbarToggle
        label="Clear formatting"
        disabled={off}
        onClick={() => chain().unsetAllMarks().clearNodes().unsetTextAlign().run()}
      >
        <RemoveFormatting />
      </ToolbarToggle>
      <div className="ml-auto">
        <ToolbarToggle label="Edit HTML source" pressed={source} onClick={onToggleSource}>
          <Code />
          <span>Source</span>
        </ToolbarToggle>
      </div>
    </div>
  );
}

export function RichTextEditor({
  id,
  value,
  onChange,
  className,
  'aria-describedby': describedBy,
}: {
  id?: string;
  /** HTML. */
  value: string;
  onChange: (html: string) => void;
  className?: string;
  'aria-describedby'?: string;
}) {
  const [source, setSource] = useState(false);
  const [sourceText, setSourceText] = useState('');

  const editor = useEditor({
    // Rendered on the client only: avoids a hydration mismatch.
    immediatelyRender: false,
    extensions: [
      StarterKit.configure({
        heading: { levels: [2, 3] },
        code: false,
        codeBlock: false,
        link: { openOnClick: false, autolink: true, defaultProtocol: 'https' },
      }),
      TextStyle,
      Color,
      TextAlign.configure({ types: ['heading', 'paragraph'] }),
      Image,
    ],
    content: value,
    editorProps: {
      attributes: {
        class: 'rich-text-content min-h-40 px-3 py-2 outline-none',
        ...(id && { id }),
        ...(describedBy && { 'aria-describedby': describedBy }),
        'aria-multiline': 'true',
        role: 'textbox',
      },
    },
    onUpdate: ({ editor: e }) => onChange(e.isEmpty ? '' : e.getHTML()),
  });

  // Outside changes (a reset after saving, the server's sanitized copy) replace the content.
  useEffect(() => {
    if (!editor || source) return;
    const current = editor.isEmpty ? '' : editor.getHTML();
    if (value !== current) editor.commands.setContent(value, { emitUpdate: false });
  }, [editor, value, source]);

  function toggleSource() {
    if (!editor) return;
    if (source) {
      editor.commands.setContent(sourceText, { emitUpdate: false });
      onChange(editor.isEmpty ? '' : editor.getHTML());
      setSource(false);
    } else {
      setSourceText(editor.isEmpty ? '' : editor.getHTML());
      setSource(true);
    }
  }

  return (
    <div
      className={cn(
        'overflow-hidden rounded-md border bg-transparent shadow-xs focus-within:border-ring focus-within:ring-[3px] focus-within:ring-ring/50 dark:bg-input/30',
        className,
      )}
    >
      {editor ? (
        <Toolbar editor={editor} source={source} onToggleSource={toggleSource} />
      ) : (
        <div className="h-9 border-b" />
      )}
      {source ? (
        <Textarea
          value={sourceText}
          onChange={event => {
            setSourceText(event.target.value);
            onChange(event.target.value);
          }}
          aria-label="HTML source"
          spellCheck={false}
          className="min-h-40 rounded-none border-0 font-mono text-xs shadow-none focus-visible:ring-0 dark:bg-transparent"
        />
      ) : (
        <EditorContent editor={editor} />
      )}
    </div>
  );
}
