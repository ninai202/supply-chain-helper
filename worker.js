export default {
  async fetch(request, env) {
    const url = new URL(request.url);

    // 跨域处理
    const corsHeaders = {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    };

    if (request.method === 'OPTIONS') {
      return new Response(null, { headers: corsHeaders });
    }

    // 搜索产品
    if (url.pathname === '/search' && request.method === 'POST') {
      try {
        const { keyword } = await request.json();
        if (!keyword) {
          return new Response(JSON.stringify({ error: '缺少关键词' }), { 
            status: 400, 
            headers: { ...corsHeaders, 'Content-Type': 'application/json' } 
          });
        }

        const searchTerms = keyword.split(/[\s,，]+/).filter(t => t.length > 0);
        let conditions = [];
        let params = [];

        searchTerms.forEach(term => {
          const likeTerm = `%${term}%`;
          conditions.push('(产品名称 LIKE ? OR 型号 LIKE ? OR 类目 LIKE ? OR 卖点 LIKE ?)');
          params.push(likeTerm, likeTerm, likeTerm, likeTerm);
        });

        const whereClause = conditions.join(' AND ');
        const sql = `SELECT * FROM products WHERE ${whereClause} LIMIT 100`;
        
        const { results } = await env.DB.prepare(sql).bind(...params).all();
        
        return new Response(JSON.stringify({ results, total: results.length }), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }

    // AI 对话
    if (url.pathname === '/chat' && request.method === 'POST') {
      try {
        const { message, history } = await request.json();
        if (!message) {
          return new Response(JSON.stringify({ error: '缺少消息' }), {
            status: 400,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        // 搜索相关产品
        const searchTerms = message.split(/[\s,，]+/).filter(t => t.length > 1);
        let allResults = [];
        
        if (searchTerms.length > 0) {
          let conditions = [];
          let params = [];
          searchTerms.forEach(term => {
            const likeTerm = `%${term}%`;
            conditions.push('(产品名称 LIKE ? OR 类目 LIKE ?)');
            params.push(likeTerm, likeTerm);
          });
          const sql = `SELECT * FROM products WHERE ${conditions.join(' OR ')} LIMIT 50`;
          const { results } = await env.DB.prepare(sql).bind(...params).all();
          allResults = results;
        }

        const systemPrompt = `你是一个资深的供应链运营专家。用户拥有一个产品货盘数据库，本次搜索到 ${allResults.length} 条相关产品。

请根据用户需求生成专业的供应方案，包含：
1. **需求分析**：提炼品类、数量、预算、时效要求
2. **产品匹配**：从搜索结果中推荐最合适的产品组合
3. **成本分析**：计算总成本、建议售价、预估利润
4. **风险提示**：指出缺货、价格波动等风险

使用 Markdown 表格展示推荐产品，最后附上 \`\`\`csv 代码块以便下载。`;

        const messages = [
          { role: 'system', content: systemPrompt },
          { role: 'system', content: `当前搜索到的产品数据（共${allResults.length}条）：\n${JSON.stringify(allResults, null, 2)}` },
          ...(history || []).slice(-10),
          { role: 'user', content: message }
        ];

        const aiResponse = await fetch('https://api.deepseek.com/v1/chat/completions', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${env.DEEPSEEK_API_KEY}`
          },
          body: JSON.stringify({
            model: 'deepseek-chat',
            messages: messages,
            temperature: 0.5,
            max_tokens: 6000
          })
        });

        const aiData = await aiResponse.json();
        
        if (aiData.error) {
          return new Response(JSON.stringify({ error: aiData.error.message }), {
            status: 500,
            headers: { ...corsHeaders, 'Content-Type': 'application/json' }
          });
        }

        return new Response(JSON.stringify(aiData), {
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      } catch (err) {
        return new Response(JSON.stringify({ error: err.message }), {
          status: 500,
          headers: { ...corsHeaders, 'Content-Type': 'application/json' }
        });
      }
    }

    return new Response('Supply Chain API', { headers: corsHeaders });
  }
};