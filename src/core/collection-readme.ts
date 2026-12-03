/**
 * The README a published collection ships with.
 *
 * It is a landing page, not a copy of the manifest: the install command at the
 * top so a reader can paste it and get that release, the members and where each
 * comes from, and the collection's description.
 *
 * Pure: it turns what the publish already decided into text. It reads no file
 * and calls no command, so both `create` modes render the same README, a test
 * reads it without a repository, and the terminal prints the very command this
 * file holds.
 */

/** A member of the collection, in the order the manifest lists them. */
export interface ReadmeMember {
  /** The skill's name. */
  readonly skill: string;
  /** Where the skill itself comes from: `.` for this collection, or `owner/repo`. */
  readonly source: string;
}

/** Everything the README says, decided before the publish reaches GitHub. */
export interface ReadmeInput {
  /** The collection's name, which is also its repository's name. */
  readonly name: string;
  /** The collection's description, shown as the repository's About text. */
  readonly description: string;
  /** The released version, without the `v` prefix. */
  readonly version: string;
  /** The organization that owns the repository, or null for the user's own account. */
  readonly owner: string | null;
  readonly skills: readonly ReadmeMember[];
}

/** The parts of a collection that name where to install it from. */
export type InstallTarget = Pick<ReadmeInput, 'name' | 'owner' | 'version'>;

/**
 * The source spec an install of this collection reads: `github:<owner>/<name>`,
 * or `github:<name>` when the account that owns the repository is unknown.
 *
 * `owner/name` is what `kitcrate add` parses, so a repository owned by an
 * organization names it. Without the owner there is nothing that can be
 * guessed, so the bare name is used: `gh` still resolves it to the
 * authenticated user, and the command stays one a reader can paste.
 */
export function collectionInstallSource(owner: string | null, name: string): string {
  return owner === null ? `github:${name}` : `github:${owner}/${name}`;
}

/**
 * The command that installs this release, exactly as the README prints it and
 * the command prints it, so a paste from either place is the same command.
 */
export function collectionInstallCommand(target: InstallTarget): string {
  const source = collectionInstallSource(target.owner, target.name);
  return `npx kitcrate add ${source}@v${target.version}`;
}

/**
 * The README for a published collection, as markdown with a trailing newline.
 *
 * GitHub renders it, so it stays plain real markdown: a title, one command in a
 * fenced block, two short sections. No badges, no images, no wrapper element,
 * none of which GitHub renders the way a browser renders them.
 */
export function renderCollectionReadme(input: ReadmeInput): string {
  const command = collectionInstallCommand(input);

  const blocks: string[] = [
    `# ${input.name}`,
    ['Install this collection with one command:', '', '```sh', command, '```'].join('\n'),
    whatIsInIt(input.skills),
    `## About\n\n${input.description}`,
    installing(command),
    footer(input),
  ];

  return `${blocks.filter((block) => block !== '').join('\n\n')}\n`;
}

/** The members, each naming the repository its skill is installed from. */
function whatIsInIt(skills: readonly ReadmeMember[]): string {
  const lines = skills.map(
    (member) => `- \`${member.skill}\` from ${describeSource(member.source)}`
  );

  // A member from another repository is served by that repository, not by this
  // one, so a reader knows where to look for it.
  const elsewhere = skills.some((member) => member.source !== '.');
  if (elsewhere) {
    lines.push(
      '',
      'A member from another repository is installed from that repository, so it has to be reachable when you install the collection.'
    );
  }

  return ["## What's in it", '', ...lines].join('\n');
}

/** Where a member comes from, in the words the README uses for it. */
function describeSource(source: string): string {
  return source === '.' ? 'this collection' : source;
}

/** The two scopes the install command can be given. */
function installing(command: string): string {
  return [
    '## Installing',
    '',
    '```sh',
    command,
    `${command} --global`,
    '```',
    '',
    'The project is the default, and it installs into `.agents/skills` in the current project.',
    '`--global` installs into `~/.agents/skills`, shared by every project on the machine.',
  ].join('\n');
}

/** One line naming the release this README was written for. */
function footer(input: ReadmeInput): string {
  return `Version ${input.version}, released as the v${input.version} tag.`;
}
