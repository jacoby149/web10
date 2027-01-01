"""Write main.tex: the ninth draft's measurements under the tenth draft's argument.

One-time assembly, kept so the changes between the drafts can be read in one place.
Edit main.tex directly from now on.
"""

from pathlib import Path

HERE = Path(__file__).resolve().parent
s = (HERE.parent / "ninth-draft/main.tex").read_text()


def swap(old, new):
    global s
    assert s.count(old) == 1, (s.count(old), old[:80])
    s = s.replace(old, new)


def between(start, end, new):
    global s
    assert s.count(start) == 1 and end in s, (start[:60], end[:60])
    i = s.index(start)
    s = s[:i] + new + s[s.index(end, i):]


# --- VLDB format, with names and links -------------------------------------------------
between("% DRAFT V9", "\\usepackage{enumitem}", r"""% DRAFT V10, for PVLDB. Build: tectonic main.tex
\documentclass[sigconf, nonacm]{acmart}
\usepackage{pvldb}
\renewcommand\vldbdoi{XX.XX/XXX.XX}
\renewcommand\vldbpages{XXX-XXX}
\renewcommand\vldbavailabilityurl{https://github.com/jacoby149/web10}
""")
a = s.index("\\newif\\ifanon")
s = s[:a] + r"""\newcommand{\sys}{web10}
\newcommand{\evidence}[2]{\href{https://github.com/jacoby149/web10/tree/ae27a2f31882dffd2d28c2734a06572c1b8048dd/#1}{#2}}
""" + s[s.index("\\newcommand{\\rack}"):]
swap("\\usetikzlibrary{positioning,arrows.meta,fit}", "\\usetikzlibrary{positioning,arrows.meta,fit,calc}")
between("\\setcopyright{none}", "\\begin{abstract}", r"""\title{Your Data, Your Rules: Composing Applications and Communities over User-Controlled Data}
\author{Jacob Hoffman}
\affiliation{\institution{Independent}\country{}}
\tikzset{>=Stealth,
  card/.style={draw=gray!65,rounded corners=2pt,align=center,inner sep=4pt,font=\footnotesize},
  own/.style={card,draw=old,fill=old!9},
  given/.style={card,draw=new,fill=new!8},
  guard/.style={card,draw=gate,fill=gate!7}}
\begin{document}
""")

# --- The argument ----------------------------------------------------------------------
between("\\begin{abstract}", "\\end{abstract}", r"""\begin{abstract}
People should be able to keep their data in one place, decide who and what may
use it, and still have applications that are fast and communities that connect.
Existing systems give up one of these. Personal data stores make every view
across people a distributed query. Social protocols make every new kind of view
a new backend. \textbf{\sys} is a deployed system that keeps all three, by
letting many people's data share one columnar store behind a boundary that each
person controls.

Applications send SQL over services they name themselves. The node restricts
every table to what the reader may see before anything is joined or counted. A
social network, a file drive, a writing tool, games and worksheets run on one
node this way and use each other's data without backends of their own. Across
nodes, a reader sets how much of a page each community supplies. We show that no
node can take more than its share by inflating its own numbers.

Generality had a price: with a million accounts on one server, no feed ever
loaded. We remove it with indexes, totals and rankings that applications
declare and the same boundary protects, and prove that a popular kind of
freshness decay is exactly the merge of two stored lists. One 16-thread server
with a 2014 processor now holds a million accounts and 1.6 billion views, loads a
feed in about half a second, and serves every screen and write together at five
feeds per second with every answer checked.
\end{abstract}
"""[: -len("\\end{abstract}\n")])
swap("\\maketitle\n", "\\maketitle\n\\vldbtopmatter\n")

between("A creator can download every post", "\\begin{figure*}[t]\n\\centering\n\\begin{tikzpicture}[font=\\footnotesize,>=Stealth,", r"""A creator can download every post they ever made and still lose what made the
posts valuable: who follows them, who belongs to their groups, and who they
allowed to read what. A person who joins a second application starts again with
an empty profile. A member of two communities on two servers reads two feeds.
Owning data should mean more than holding an export file. It should mean that
every application a person trusts can compute over it, under rules that person
sets.

Three properties make that useful, and systems tend to provide two.

\textbf{Control without isolation.} Solid~\cite{solid2016,solid-protocol2024}
gives each person a pod with its own access rules. A view across people must then
visit many pods, or depend on an index that someone else builds and that has to
respect every pod's rules.

\textbf{New applications without new backends.} AT
Protocol~\cite{kleppmann2024} lets anyone define new kinds of record. An
application whose view no existing service provides must copy records from the
network, store them, and serve queries itself~\cite{at-statusphere}. Mastodon's
interface offers social operations, and an application with other data brings its
own server~\cite{mastodon-rest}.

\textbf{Connected communities without one ranking.} Federated servers exchange
posts, and the reader gets whatever the merged timeline produces. A large, loud
server drowns a small one. The reader cannot ask for a tenth of the page from one
community and the rest from another.

\sys{} is a deployed system that provides all three. A node keeps many people's
documents in one columnar store, ClickHouse~\cite{clickhouse2024}. Access is
data: a grant is a row that its owner can add or remove. An application names its
own services, such as \texttt{posts} or \texttt{scores}, and sends SQL over them.
The node has no feed endpoint and no posts table. It replaces each service name
with the rows this reader may see, and runs the result. Readers who belong to
several nodes combine them in the client, with a fader for each.

This generality was safe and, at scale, useless. With 1,000,000 accounts on a
16-thread server, no feed finished, even alone on an idle machine. Each query read
about 170 million rows to show 20 posts. The usual repair is a feed service, which
would have served one application and ended the experiment. Instead we asked what
feeds, leaderboards, shops and notes have in common. Each asks small questions:
what is new in these groups, what points at this, how many, which are best.
Applications now declare those questions, and the node keeps the answers behind
the same boundary.

This paper makes five contributions.
\begin{enumerate}[leftmargin=*,nosep]
\item \textbf{A shared store with user-controlled composition}
(\S\ref{sec:model}--\S\ref{sec:compare}). Seven kinds of application share one
node and each other's data. We show what each would need on Solid, AT Protocol and
Mastodon.
\item \textbf{A server mixer} (\S\ref{sec:mixer}). The reader sets each
community's share of a page. We bound the error, and show that a node cannot
enlarge its share by lying about its own popularity.
\item \textbf{Declared, permission-bounded indexes}
(\S\ref{sec:index}, \S\ref{sec:refresh}). Any application can index its JSON, keep
totals and search words. We show why the highest version is right when refreshes
overlap, without transactions.
\item \textbf{Tunable rankings that stay sorted} (\S\ref{sec:rank}). A capped
freshness decay is the exact merge of two time-independent lists.
\item \textbf{An evaluation that includes the failures} (\S\ref{sec:eval}). One
server, one million accounts, 1.6 billion views, every page compared with an
independent answer, and a replication experiment that breaks the permission check.
\end{enumerate}

""")

# --- Comparison: the diagrams the ninth draft lost ---------------------------------------
swap("\\section{Indexes any application can declare}", r"""\section{Where does the join happen?}
\label{sec:compare}

Take one concrete page: a game's leaderboard that shows each player's score beside
the name and picture they chose in a social application, leaving out anyone who
has not shared theirs. The data comes from two applications and many people, and
each person has their own rules. Every architecture must do this join somewhere.

\begin{figure*}[t]
\centering
\begin{tikzpicture}[node distance=5mm]
% Solid
\node[font=\small\bfseries] (t1) {Solid: the application joins};
\node[own,below=2mm of t1,text width=50mm] (sa) {\textbf{The game}\\fetch, check, join, sort, page};
\node[card,below left=13mm and -14mm of sa,text width=10mm] (p1) {pod\\Ana};
\node[card,right=2.5mm of p1,text width=10mm] (p2) {pod\\Ben};
\node[card,right=2.5mm of p2,text width=10mm] (p3) {pod\\Chloe};
\node[card,right=2.5mm of p3,text width=10mm] (p4) {pod\\\ldots};
\foreach \p in {p1,p2,p3,p4}{\draw[<->,gray!80] (sa) -- (\p);}
\node[own,below=5mm of $(p2.south)!0.5!(p3.south)$,text width=50mm] (si) {or an added index that copies pods\\and must honor every pod's rules};
% AT
\node[font=\small\bfseries,right=23mm of t1] (t2) {AT Protocol: a new backend joins};
\node[own,below=2mm of t2,text width=50mm] (aa) {\textbf{The game}};
\node[own,below=4.5mm of aa,text width=50mm] (a3) {serve queries over the copy};
\node[own,below=2.5mm of a3,text width=50mm] (a2) {store it: engine, schema, indexes};
\node[own,below=2.5mm of a2,text width=50mm] (a1) {copy records: create, update, delete};
\node[card,below=4.5mm of a1,text width=50mm] (ar) {people's repositories};
\draw[->] (ar)--(a1);\draw[->] (a1)--(a2);\draw[->] (a2)--(a3);\draw[->] (a3)--(aa);
% web10
\node[font=\small\bfseries,right=17mm of t2] (t3) {\sys{}: the node joins};
\node[own,below=2mm of t3,text width=50mm] (wa) {\textbf{The game}: one SQL query};
\node[guard,below=8.5mm of wa,text width=50mm] (w1) {the boundary: only rows this reader may see};
\node[given,below=4mm of w1,text width=50mm] (w2) {scores, profiles, posts, files:\\one store, with declared indexes};
\draw[->] ([xshift=-8mm]wa.south) -- node[left,font=\scriptsize]{SQL, token} ([xshift=-8mm]w1.north);
\draw[<-] ([xshift=8mm]wa.south) -- node[right,font=\scriptsize]{rows} ([xshift=8mm]w1.north);
\draw[<->] (w1)--(w2);
\end{tikzpicture}
\caption{The same leaderboard on three architectures. Orange is what the
application's developer builds and runs; green and violet are supplied by the node.}
\label{fig:compare}
\end{figure*}

\begin{table*}[t]
\caption{What the interfaces provide for a new application. ``Yes'' means that it
comes with the system. These are properties of the designs, not measurements.}
\label{tab:compare}
\footnotesize\setlength{\tabcolsep}{4pt}
\begin{tabular}{lllll}
\toprule
& Solid & AT Protocol & Mastodon & \sys{} \\
\midrule
New kinds of data & yes & yes, as record types & in the app's own server & yes, as services \\
Private data with per-person rules & yes, per resource & public repositories & per post & yes, per group and service \\
Query across many people & visit pods or add an index & existing service or build one & fixed social operations & yes, application SQL \\
New indexes and rankings & in the added index & in the built service & no & declared by the application \\
Reuse another application's data & yes & yes & social data & yes, in the same query \\
Reader sets each server's share & no & feeds are chosen whole & no & yes \\
What the developer operates & the index, if any & the service, if built & a server & nothing \\
What people give up & fast views across people & custom views without a service & custom views & isolation from the node's other users \\
\bottomrule
\end{tabular}
\end{table*}

Figure~\ref{fig:compare} draws three answers. \textbf{In Solid}, data stays in
pods. The application visits each player's pod, which makes latency follow the
number of people, or it relies on an index outside the pods. That index can be
built, and it then has to learn and enforce what every pod would have said.
\textbf{In AT Protocol}, public records flow through the network. If an existing
service already answers the query, the application uses it. Otherwise its
developer writes the three parts shown: a process that follows record changes, a
database with a schema and indexes, and a server. The protocol's own tutorial
application does this with a synchronization tool, SQLite and a web
server~\cite{at-statusphere}. \textbf{In \sys{}}, both services are already in one
store, under the rules their owners set, and the developer writes the query.
Mastodon's interface supplies profiles and posts but no place for scores, so the
game runs a server for them.

Table~\ref{tab:compare} sets out the trade. \sys{} is not free: people on a node
share its capacity and trust its operator, where a pod can have an operator of its
own. What they get is that a small developer can build something that works across
everyone who agreed, with nothing to run.

\section{Indexes any application can declare}""")

# --- The mixer --------------------------------------------------------------------------
swap("\\section{More than one node}\n\\label{sec:nodes}\n", r"""\section{Mixing communities}
\label{sec:mixer}

People belong to more than one community, and communities want their own servers,
names and rules. The question is what a reader sees when they follow people on
several. Merging everything by score has two faults. Scores are not comparable: a
post with 50 likes may be the best of the year on one node and ordinary on another,
so the busiest node takes the page. And they are not trustworthy: each node counts
its own likes, so a node that lies is rewarded.

\sys{} lets the reader decide. Each server has a fader from 0 to 100
(Figure~\ref{fig:mixer}). A reader can take most of a page from home and a tenth
from a community they want to keep in view, or silence one for a week without
unfollowing anyone. The faders work for posts, video, short video, music, and for
the directories of people and groups.

\begin{figure}[t]
\centering
\begin{tikzpicture}[node distance=3mm]
\node[given,text width=17mm] (n1) {\textbf{Home}\\own ranking};
\node[given,below=of n1,text width=17mm] (n2) {\textbf{Music}\\own ranking};
\node[given,below=of n2,text width=17mm] (n3) {\textbf{Town}\\own ranking};
\foreach \n/\w/\l in {n1/14/70,n2/4/20,n3/2/10}{
  \draw[gray!60,line width=2.2pt,line cap=round] ($(\n.east)+(4mm,0)$) -- ++(20mm,0);
  \draw[new,line width=2.2pt,line cap=round] ($(\n.east)+(4mm,0)$) -- ++(\w mm,0);
  \node[circle,draw=new,fill=white,inner sep=1.6pt] at ($(\n.east)+(4mm+\w mm,0)$) {};
  \node[font=\scriptsize,anchor=west] at ($(\n.east)+(25mm,0)$) {\l};}
\node[card,right=36mm of n2,text width=17mm] (page) {\textbf{One page}\\20 posts:\\14, 4, 2};
\foreach \n in {n1,n2,n3}{\draw[->,gray!80] ($(\n.east)+(30.5mm,0)$) -- (page);}
\end{tikzpicture}
\\[3mm]
\includegraphics[width=\columnwidth]{figs/controls.png}
\caption{Top: the reader sets the shares, and each node ranks only its own posts.
Bottom: the controls in the deployed application, with one server connected.}
\label{fig:mixer}
\end{figure}

\textbf{Method.} The client sends the same query, with the reader's token, to each
chosen node. Each node applies its own rules and returns its best posts in order.
The client fills the page seat by seat. For every seat each source with weight
$w_i$ gains credit $w_i$, the source with the most credit supplies its next post,
and that source pays $W=\sum_i w_i$. Credits carry over to the next page. This is
smooth weighted round-robin, long used to balance requests between servers; here
it divides a reader's attention.

\begin{claim}
Let $k$ sources with fixed weights always have a next post, and let $c_i(n)$ be
how many of the first $n$ posts come from source $i$. At the end of every page,
\[ c_i(n) < n\,\frac{w_i}{W} + 1 \quad\text{and}\quad c_i(n) > n\,\frac{w_i}{W}-(k-1). \]
\end{claim}
\begin{proof}
After $n$ seats the credit of $i$ is $e_i = n\,w_i - c_i(n)\,W$, and all credits
sum to zero. At each seat the credits, after the gains, sum to $W>0$, so the
largest is positive, and after paying $W$ it exceeds $-W$. Other credits only
grow. So $e_i>-W$ always, which is the first bound. Because the credits sum to
zero, $e_i=-\sum_{j\ne i}e_j<(k-1)W$, which is the second.
\end{proof}

With two servers the share is therefore never off by a whole post, after the first
page or the hundredth, and a server at 1\% appears once in about a hundred posts
and is not rounded away.

\textbf{A node cannot buy attention with false numbers.} The bound does not mention
scores. A node that multiplies its likes by a thousand changes the order of its own
posts and nothing else. Its share is set by the reader, who can see where each post
came from and turn the fader down.

\textbf{Failure.} Each source keeps its own position. If a node is unreachable or
refuses the reader, its seats go to the others, the page says so, and its position
does not move, so nothing is skipped when it returns. A refused token is never
retried anonymously. Adding a server to the list does not send it anything; the
reader approves each address before their token goes there.

\section{More than one node}
\label{sec:nodes}
""")
swap("database. A client that wants\nseveral nodes sends its query to each and merges what comes back. Because the\nindexes are declared on each node, a query that is a seek on one is a seek on\nevery node that declared the same index, and the plain query elsewhere.",
     "database. The mixer of\n\\S\\ref{sec:mixer} rests on this: every node that supplies part of a page has\nchecked the reader against its own rules.")

# --- Evaluation ---------------------------------------------------------------------------
swap("whether the node stayed generic\n(\\S\\ref{sec:ev-generic})", "whether the node stayed generic\n(\\S\\ref{sec:ev-generic}), whether the mixer keeps its promises\n(\\S\\ref{sec:ev-mixer})")
swap("\\textbf{How many people is that?}", r"""\textbf{Is that a lot?} One public figure helps with scale. Mastodon's operators
report that mastodon.social serves up to 300,000 daily users from 9 to 15 machines
of 16 cores and 64\,GB~\cite{mastodon-ops2026}, or about 20,000 to 33,000 for each
machine. Our estimate below is in the same range on one machine with half the
memory. It is not a like-for-like comparison. Theirs is real traffic over whole
days, including delivery to other servers and media processing. Ours is an
estimate from one-minute bursts. We take from it only that a general query
interface need not cost an order of magnitude.

\textbf{How many people is that?}""")
swap("\\subsection{Where should access be checked?}", r"""\subsection{Does the mixer keep its promises?}
\label{sec:ev-mixer}

Not yet measured end to end. We have built a two-node harness that runs the
application's own mixer code against two isolated nodes with independent signing
keys (\texttt{research/mixer-demo/}), testing share allocation across
weights, removal of a foreign member, node outage and recovery, and resuming from
a saved cursor. A passing run is pending: the first attempt passed the mix and
order checks but failed the check that resuming from a saved cursor matches an
uninterrupted read, which remains to be diagnosed.

\subsection{Where should access be checked?}""")
swap("\\textbf{Data that people control.} Solid", "\\textbf{Data that people control.} Section~\\ref{sec:compare} compares designs. Solid")
swap("ActivityPub~\\cite{activitypub2018} exchanges", "ActivityPub~\\cite{activitypub2018} exchanges")
swap("\\textbf{Feeds and ranking.} Feeding Frenzy", "\\textbf{Feeds and ranking.} Bluesky lets readers choose among whole feeds that\nothers run; the mixer divides one page among communities. Feeding Frenzy")
swap("\\textbf{Scale-out.}", r"""\textbf{The mixer.} It reads other nodes through ordinary queries and not yet
through their declared indexes. The million-account results are for one node, and
a page that mixes several large nodes would today be slow on each. Posts are
compared within a node only, so the same post on two nodes appears twice.

\textbf{Scale-out.}""")
between("Letting people set the rules and letting applications write the queries need not", "\\bibliographystyle", r"""People can keep their data in one place, set the rules for it, and lose neither
applications nor company. Different applications can share it in one query, with no
backend of their own. Different communities can share a page, in proportions the
reader chooses and no server can inflate. None of this has to be slow: the access
filter and the fast path can be the same prefix of the same sorted table, and a
node that knows only documents, groups and keys can hold a million-account social
network on one old server. What it takes is careful derived data, derived from
originals, checked again at the end, and honest about the single server that its
correctness rests on.

""")
(HERE / "main.tex").write_text(s)
