import OpenAI from 'openai';
import { GoogleGenAI } from '@google/genai';
import { Ollama } from 'ollama';

/**
 * Unified AI Provider System with automatic fallback
 * Supports OpenAI, Gemini, and Ollama with intelligent provider selection
 */

class AIProviderManager {
  constructor() {
    this.providers = new Map();
    this.setupProviders();
    this.primaryProvider = process.env.AI_PRIMARY_PROVIDER || 'openai';
    this.fallbackOrder = this.getFallbackOrder();
  }

  setupProviders() {
    // OpenAI Provider
    if (process.env.OPENAI_API_KEY) {
      try {
        this.providers.set('openai', {
          client: new OpenAI({ apiKey: process.env.OPENAI_API_KEY }),
          model: process.env.OPENAI_MODEL || 'gpt-4o',
          type: 'openai',
          available: true,
          lastError: null
        });
      } catch (error) {
        console.warn('Failed to initialize OpenAI provider:', error.message);
      }
    }

    // Gemini Provider
    if (process.env.GEMINI_API_KEY) {
      try {
        this.providers.set('gemini', {
          client: new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY }),
          model: process.env.GEMINI_MODEL || 'gemini-2.5-flash',
          type: 'gemini',
          available: true,
          lastError: null
        });
      } catch (error) {
        console.warn('Failed to initialize Gemini provider:', error.message);
      }
    }

    // Ollama Provider (for local models)
    if (process.env.OLLAMA_ENABLED === 'true') {
      try {
        const ollamaHost = process.env.OLLAMA_HOST || 'http://localhost:11434';
        this.providers.set('ollama', {
          client: new Ollama({ host: ollamaHost }),
          model: process.env.OLLAMA_MODEL || 'llama3.2',
          type: 'ollama',
          available: true,
          lastError: null
        });
      } catch (error) {
        console.warn('Failed to initialize Ollama provider:', error.message);
      }
    }

    console.log(`🤖 AI Providers initialized: ${Array.from(this.providers.keys()).join(', ')}`);
  }

  getFallbackOrder() {
    const primary = this.primaryProvider;
    const all = ['openai', 'gemini', 'ollama'];
    return [primary, ...all.filter(p => p !== primary)];
  }

  async generateContent(prompt, options = {}) {
    const { 
      systemPrompt = '',
      maxTokens = 2000,
      temperature = 0.7,
      requireJSON = false,
      retryCount = 0
    } = options;

    for (const providerName of this.fallbackOrder) {
      const provider = this.providers.get(providerName);
      
      if (!provider || !provider.available) {
        continue;
      }

      try {
        console.log(`🔄 Attempting to use ${providerName} provider...`);
        
        let response;
        switch (provider.type) {
          case 'openai':
            response = await this.callOpenAI(provider, prompt, systemPrompt, {
              maxTokens,
              temperature,
              requireJSON
            });
            break;
          case 'gemini':
            response = await this.callGemini(provider, prompt, systemPrompt, {
              maxTokens,
              temperature,
              requireJSON
            });
            break;
          case 'ollama':
            response = await this.callOllama(provider, prompt, systemPrompt, {
              maxTokens,
              temperature,
              requireJSON
            });
            break;
          default:
            throw new Error(`Unknown provider type: ${provider.type}`);
        }

        // Validate JSON if required
        if (requireJSON && response) {
          try {
            JSON.parse(response); // Test if valid JSON
          } catch (parseError) {
            console.warn(`❌ ${providerName} returned invalid JSON, trying next provider`);
            const jsonError = new Error(`Invalid JSON response from ${providerName}`);
            jsonError.isJSONError = true;
            throw jsonError;
          }
        }

        // Mark provider as working
        provider.lastError = null;
        
        console.log(`✅ Successfully used ${providerName} provider`);
        return {
          content: response,
          provider: providerName,
          model: provider.model
        };

      } catch (error) {
        console.warn(`❌ ${providerName} provider failed:`, error.message);
        provider.lastError = error;

        // Mark provider as temporarily unavailable for quota/rate limit errors
        if (error.status === 429 || error.message?.includes('quota') || error.message?.includes('rate limit')) {
          provider.available = false;
          // Re-enable after 5 minutes
          setTimeout(() => {
            provider.available = true;
            console.log(`🔄 Re-enabled ${providerName} provider after rate limit cooldown`);
          }, 5 * 60 * 1000);
        }

        // For JSON errors, continue to next provider immediately
        // For other errors, also continue to next provider
        continue;
      }
    }

    // All providers failed
    throw new Error(`All AI providers failed. Last errors: ${
      Array.from(this.providers.entries())
        .map(([name, provider]) => `${name}: ${provider.lastError?.message || 'Unknown error'}`)
        .join(', ')
    }`);
  }

  async callOpenAI(provider, prompt, systemPrompt, options) {
    const messages = [];
    
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    
    messages.push({ role: 'user', content: prompt });

    const requestOptions = {
      model: provider.model,
      messages,
      max_tokens: options.maxTokens,
      temperature: options.temperature
    };

    if (options.requireJSON) {
      requestOptions.response_format = { type: 'json_object' };
    }

    const response = await provider.client.chat.completions.create(requestOptions);
    return response.choices[0].message.content;
  }

  async callGemini(provider, prompt, systemPrompt, options) {
    const fullPrompt = systemPrompt ? `${systemPrompt}\n\n${prompt}` : prompt;
    
    const requestOptions = {
      model: provider.model,
      contents: fullPrompt
    };

    if (options.requireJSON) {
      requestOptions.generationConfig = {
        responseMimeType: 'application/json'
      };
    }

    try {
      const response = await provider.client.models.generateContent(requestOptions);
      let text = response.text;
      
      // Strip markdown code blocks from Gemini responses
      if (text.includes('```')) {
        // Handle various markdown code block formats
        text = text.replace(/```json\s*\n?/, '').replace(/```\s*$/, '').trim();
      }
      
      return text;
    } catch (error) {
      // Standardize Gemini errors
      if (error.status === 429 || error.message?.includes('quota') || error.message?.includes('RATE_LIMIT')) {
        const standardError = new Error('Rate limit exceeded');
        standardError.status = 429;
        throw standardError;
      }
      throw error;
    }
  }

  async callOllama(provider, prompt, systemPrompt, options) {
    const messages = [];
    
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    
    messages.push({ role: 'user', content: prompt });

    try {
      const response = await provider.client.chat({
        model: provider.model,
        messages,
        options: {
          temperature: options.temperature,
          num_predict: options.maxTokens
        }
      });

      return response.message.content;
    } catch (error) {
      // Standardize Ollama errors 
      if (error.message?.includes('rate') || error.message?.includes('limit')) {
        const standardError = new Error('Rate limit exceeded');
        standardError.status = 429;
        throw standardError;
      }
      throw error;
    }
  }

  getProviderStatus() {
    const status = {};
    for (const [name, provider] of this.providers) {
      status[name] = {
        available: provider.available,
        model: provider.model,
        lastError: provider.lastError?.message || null
      };
    }
    return status;
  }

  setProvider(providerName) {
    if (this.providers.has(providerName)) {
      this.primaryProvider = providerName;
      this.fallbackOrder = this.getFallbackOrder();
      console.log(`🔄 Primary provider changed to: ${providerName}`);
    } else {
      throw new Error(`Provider ${providerName} not available`);
    }
  }
}

// Create singleton instance
const aiManager = new AIProviderManager();

export default aiManager;

// Helper functions for easy use
export async function generateAIResponse(prompt, options = {}) {
  return await aiManager.generateContent(prompt, options);
}

export function getAIProviderStatus() {
  return aiManager.getProviderStatus();
}

export function setAIProvider(providerName) {
  return aiManager.setProvider(providerName);
}