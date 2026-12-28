// Tour de parole de la conversation : une question à la fois, les autres attendent. Sans DOM.
export interface Question {
  text: string;
  /** Slug de l'article que la recherche favorise, ou ''. */
  article: string;
  /** Suite de la question précédente, dont la recherche reprend les mots. */
  followUp: boolean;
}

export class Thread {
  private article = '';
  private asking?: Question;
  private waiting: Question[] = [];

  get busy(): boolean {
    return !!this.asking;
  }

  /**
   * Met une question dans la file. Faux si elle est vide, ou déjà en cours ou en attente (double clic).
   * `page` : elle vient d'un champ de la page, pas du panneau. Avec `article`, elle porte sur cet article,
   * et ses suites aussi.
   */
  add(raw: string, page?: { article?: string }): boolean {
    const text = raw.trim().slice(0, 400);
    const article = page?.article ?? '';
    if (!text || [this.asking, ...this.waiting].some((q) => q?.text === text && q.article === article)) return false;
    this.waiting.push({ text, article, followUp: !page });
    return true;
  }

  /** Termine la question en cours et rend la suivante, s'il y en a une. */
  next(): Question | undefined {
    this.asking = this.waiting.shift();
    // Lu ici et non dans add() : la réponse en cours et ce qui la précède gardent leur propre sujet.
    if (this.asking) this.asking.article = this.article = this.asking.article || this.article;
    return this.asking;
  }

  /** Nouvelle conversation. */
  reset() {
    this.article = '';
    this.asking = undefined;
    this.waiting = [];
  }
}
