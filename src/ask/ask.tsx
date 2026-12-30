import Button from '@jetbrains/ring-ui-built/components/button/button';
import Checkbox from '@jetbrains/ring-ui-built/components/checkbox/checkbox';
import Input, {Size} from '@jetbrains/ring-ui-built/components/input/input';
import LoaderInline from '@jetbrains/ring-ui-built/components/loader-inline/loader-inline';
import {useCallback, useEffect, useState} from 'react';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

interface Entry {
  state: 'none' | 'starting' | 'running' | 'completed' | 'failed';
  question?: string;
  answer?: string;
  note?: string;
  problem?: string;
}

const CHECK_EVERY_MS = 3000;
const NEW_TAB = {a: ({node: _node, ...props}: {node?: unknown; href?: string}) => <a {...props} target="_blank" rel="noopener noreferrer"/>, img: () => null};

/** The sentence our backend sent, or a plain one */
function sentenceOf(error: unknown) {
  const data = (error as {data?: {error?: unknown}} | null)?.data?.error;
  return typeof data === 'string' ? data : 'YouTrack could not reach the Automatio app. Try again.';
}

export function Ask({host}: {host: Host}) {
  const [question, setQuestion] = useState('');
  const [withIssue, setWithIssue] = useState(false);
  const [entry, setEntry] = useState<Entry>();
  const [problem, setProblem] = useState('');
  const [added, setAdded] = useState(false);
  const post = useCallback(<T, >(path: string, body?: unknown) => host.fetchApp<T>(`backend/${path}`, {method: 'POST', scope: true, body}), [host]);
  const working = entry?.state === 'starting' || entry?.state === 'running';

  // The first look also brings back an answer that came while the dialog was closed
  useEffect(() => {
    if (entry && !working) return undefined;
    const timer = setTimeout(async () => {
      try {
        const next = await post<Entry>('check');
        if (!entry && next.question) setQuestion(next.question);
        setEntry(next);
      } catch (error) {
        setEntry({state: 'none'});
        setProblem(sentenceOf(error));
      }
    }, entry ? CHECK_EVERY_MS : 0);
    return () => clearTimeout(timer);
  }, [entry, working, post]);

  const ask = async () => {
    setProblem('');
    setAdded(false);
    try {
      setEntry(await post<Entry>('ask', {question, withIssue}));
    } catch (error) {
      setProblem(sentenceOf(error));
    }
  };
  const addComment = async () => {
    setProblem('');
    try {
      await post('comment');
      setAdded(true);
      host.alert('The answer is added as a comment.');
    } catch (error) {
      setProblem(sentenceOf(error));
    }
  };

  if (!entry) return <LoaderInline/>;
  const trouble = problem || (entry.state === 'failed' ? entry.problem : '');
  return (
    <main className="ask">
      <Input
        label="Question for the AI agent"
        multiline
        autoFocus
        rows={3}
        size={Size.FULL}
        maxLength={4000}
        value={question}
        disabled={working}
        onChange={event => setQuestion(event.target.value)}
      />
      <Checkbox label="Send the summary and the description of this issue along" checked={withIssue} disabled={working} onChange={event => setWithIssue(event.target.checked)}/>
      <div className="row">
        <Button primary onClick={ask} disabled={working || !question.trim()}>Ask</Button>
        {working && <LoaderInline>The agent is working. You can close this window and come back.</LoaderInline>}
      </div>
      {trouble && <p className="problem" role="alert">{trouble}</p>}
      {entry.state === 'completed' && (
        <section aria-label="Answer">
          <div className="answer"><Markdown remarkPlugins={[remarkGfm]} components={NEW_TAB}>{entry.answer}</Markdown></div>
          <p className="note">{entry.note} An AI agent can be wrong. Check what matters.</p>
          <div className="row">
            <Button onClick={addComment} disabled={added}>{added ? 'Added' : 'Add as comment'}</Button>
            <span className="note">Everybody who can read this issue will see it.</span>
          </div>
        </section>
      )}
    </main>
  );
}
