export class NewsSocial {
 constructor(sql){
 this.sql=sql;
 sql.exec('CREATE TABLE IF NOT EXISTS news_likes (article_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(article_id,user_id))');
 sql.exec("CREATE TABLE IF NOT EXISTS news_comments (id TEXT PRIMARY KEY, article_id TEXT NOT NULL, user_id TEXT NOT NULL, parent_id TEXT, body TEXT NOT NULL, created_at INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','published','removed')))");
 sql.exec('CREATE INDEX IF NOT EXISTS news_comments_article ON news_comments(article_id,state,created_at)');
 }
 counts(id){
 const likes=this.sql.exec('SELECT COUNT(*) AS n FROM news_likes WHERE article_id=?',id).toArray()[0].n;
 const comments=this.sql.exec("SELECT COUNT(*) AS n FROM news_comments WHERE article_id=? AND state='published'",id).toArray()[0].n;
 return {likes,comments};
 }
 read(id){
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id||''))return Response.json({error:'Invalid article ID'},{status:400});
 const comments=this.sql.exec("SELECT id,parent_id AS parentId,body,created_at AS createdAt FROM news_comments WHERE article_id=? AND state='published' ORDER BY created_at DESC LIMIT 100",id).toArray();
 return Response.json({id,...this.counts(id),thread:comments},{headers:{'Cache-Control':'no-store'}});
 }
}
