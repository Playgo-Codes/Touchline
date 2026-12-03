export class NewsSocial {
 constructor(sql){
 this.sql=sql;
 sql.exec('CREATE TABLE IF NOT EXISTS news_likes (article_id TEXT NOT NULL, user_id TEXT NOT NULL, created_at INTEGER NOT NULL, PRIMARY KEY(article_id,user_id))');
 sql.exec("CREATE TABLE IF NOT EXISTS news_comments (id TEXT PRIMARY KEY, article_id TEXT NOT NULL, user_id TEXT NOT NULL, parent_id TEXT, body TEXT NOT NULL, created_at INTEGER NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','published','removed')))");
 sql.exec('CREATE INDEX IF NOT EXISTS news_comments_article ON news_comments(article_id,state,created_at)');
 }
 // Call only after server-side identity and article existence verification.
 setLike(articleId,userId,liked){
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(articleId)||typeof userId!=='string'||!userId||typeof liked!=='boolean')throw Error('Invalid interaction');
 if(liked)this.sql.exec('INSERT OR IGNORE INTO news_likes(article_id,user_id,created_at) VALUES(?,?,?)',articleId,userId,Date.now());
 else this.sql.exec('DELETE FROM news_likes WHERE article_id=? AND user_id=?',articleId,userId);
 return this.counts(articleId);
 }
 submitComment(articleId,userId,body,parentId=null){
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(articleId)||typeof userId!=='string'||!userId||typeof body!=='string'||!body.trim()||body.length>1000)throw Error('Invalid comment');
 if(parentId!==null&&!this.sql.exec("SELECT id FROM news_comments WHERE id=? AND article_id=? AND state='published'",parentId,articleId).toArray().length)throw Error('Invalid reply parent');
 const recent=this.sql.exec('SELECT COUNT(*) AS n FROM news_comments WHERE user_id=? AND created_at>?',userId,Date.now()-60000).toArray()[0].n;
 if(recent>=3)throw Error('Comment rate limit');
 const id=crypto.randomUUID();
 this.sql.exec('INSERT INTO news_comments(id,article_id,user_id,parent_id,body,created_at,state) VALUES(?,?,?,?,?,?,?)',id,articleId,userId,parentId,body.trim(),Date.now(),'pending');
 return {id,state:'pending'};
 }
 moderate(id,state){
 if(typeof id!=='string'||!/^[0-9a-f-]{36}$/i.test(id)||!['published','removed'].includes(state))throw Error('Invalid moderation');
 const row=this.sql.exec('SELECT id FROM news_comments WHERE id=?',id).toArray()[0];
 if(!row)return null;
 this.sql.exec('UPDATE news_comments SET state=? WHERE id=?',state,id);
 return {id,state};
 }
 pending(){
 return this.sql.exec("SELECT id,article_id AS articleId,parent_id AS parentId,body,created_at AS createdAt FROM news_comments WHERE state='pending' ORDER BY created_at LIMIT 100").toArray();
 }
 counts(id){
 const likes=this.sql.exec('SELECT COUNT(*) AS n FROM news_likes WHERE article_id=?',id).toArray()[0].n;
 const comments=this.sql.exec("SELECT COUNT(*) AS n FROM news_comments WHERE article_id=? AND state='published'",id).toArray()[0].n;
 return {likes,comments};
 }
 batch(ids){
 const list=[...new Set(String(ids||'').split(','))];
 if(list.length>50||!list.every(id=>/^[a-zA-Z0-9_-]{1,100}$/.test(id)))return Response.json({error:'Invalid article IDs'},{status:400});
 return Response.json({articles:list.map(id=>({id,...this.counts(id)}))},{headers:{'Cache-Control':'no-store'}});
 }
 read(id){
 if(!/^[a-zA-Z0-9_-]{1,100}$/.test(id||''))return Response.json({error:'Invalid article ID'},{status:400});
 const comments=this.sql.exec("SELECT id,parent_id AS parentId,body,created_at AS createdAt FROM news_comments WHERE article_id=? AND state='published' ORDER BY created_at DESC LIMIT 100",id).toArray();
 return Response.json({id,...this.counts(id),thread:comments},{headers:{'Cache-Control':'no-store'}});
 }
}
